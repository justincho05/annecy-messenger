"""Framework-neutral HTTP handlers. The host supplies a verified, unexpired session."""
import hmac
import json
import re
import sqlite3
from urllib.parse import parse_qsl
from contextlib import closing, contextmanager
from dataclasses import dataclass
from node_bridge import NodeUnavailable


@dataclass(frozen=True)
class Session:
    user_id: int
    csrf_token: str


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code


def not_found():
    return ApiError(404, "RESOURCE_NOT_FOUND", "요청한 항목을 찾을 수 없습니다.")


# Database
@contextmanager
def transaction(db_path, *, writing):
    with closing(sqlite3.connect(db_path, isolation_level=None, timeout=3)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            conn.execute("BEGIN IMMEDIATE" if writing else "BEGIN")
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise


def write(db_path):
    return transaction(db_path, writing=True)


# Permissions
def require_active_member(conn, wid, uid):
    row = conn.execute("""
        SELECT 1 FROM workspace_members
        WHERE workspace_id=? AND user_id=? AND status='active'
    """, (wid, uid)).fetchone()
    if row is None:
        raise not_found()


def require_access(conn, wid, cid, uid):
    row = conn.execute("""
        SELECT 1 FROM conversation_access
        WHERE workspace_id=? AND conversation_id=? AND user_id=?
    """, (wid, cid, uid)).fetchone()
    if row is None:
        raise not_found()


# SQL functions
def accept_pending(conn, wid, iid, uid):
    return conn.execute("""
        UPDATE channel_invitations SET status='accepted', resolved_at=CURRENT_TIMESTAMP
        WHERE workspace_id=? AND id=? AND invitee_id=? AND status='pending'
        RETURNING id AS invitation_id, conversation_id, status
    """, (wid, iid, uid)).fetchone()


def recipient_invitation(conn, wid, iid, uid):
    return conn.execute("""
        SELECT i.id AS invitation_id, i.conversation_id, i.status,
               EXISTS (SELECT 1 FROM private_channel_members AS m
                       WHERE m.conversation_id=i.conversation_id
                         AND m.user_id=i.invitee_id) AS still_member
        FROM channel_invitations AS i
        WHERE i.workspace_id=? AND i.id=? AND i.invitee_id=?
    """, (wid, iid, uid)).fetchone()


def find_message(conn, wid, cid, uid, key):
    return conn.execute("""
        SELECT m.id, m.conversation_id, m.sender_id, u.display_name,
               m.body, m.created_at, m.client_message_id
        FROM messages AS m JOIN users AS u ON u.id=m.sender_id
        WHERE m.workspace_id=? AND m.conversation_id=?
          AND m.sender_id=? AND m.client_message_id=?
    """, (wid, cid, uid, key)).fetchone()


def insert_message(conn, wid, cid, uid, key, body):
    conn.execute("""
        INSERT INTO messages(workspace_id, conversation_id, sender_id, client_message_id, body)
        VALUES (?, ?, ?, ?, ?)
    """, (wid, cid, uid, key, body))


# Services
def accept_invitation(db_path, wid, iid, uid):
    with write(db_path) as conn:
        require_active_member(conn, wid, uid)
        row = accept_pending(conn, wid, iid, uid)
        if row is not None:
            return dict(row)
        previous = recipient_invitation(conn, wid, iid, uid)
        if previous is None:
            raise not_found()
        if previous["status"] != "accepted" or not previous["still_member"]:
            raise ApiError(409, "INVITATION_NO_LONGER_VALID", "더 이상 수락할 수 없는 초대입니다.")
        return {k: previous[k] for k in ("invitation_id", "conversation_id", "status")}


def sync_mentions(conn, cid, author, parent, reply, body):
    recipients = set()
    if body and "@" in body:
        members = conn.execute("""SELECT u.display_name,u.id FROM users u JOIN conversation_access a
            ON a.user_id=u.id WHERE a.conversation_id=? ORDER BY length(u.display_name) DESC""",(cid,))
        names = {row["display_name"]: row["id"] for row in members}
        if names:
            pattern = r"(?<![\w@])@(" + "|".join(map(re.escape,names)) + r")(?!\w)"
            recipients = {names[m[1]] for m in re.finditer(pattern,body)} - {author}
    existing = {row[0] for row in conn.execute("SELECT recipient FROM mentions WHERE parent_id=? AND reply_id=?", (parent,reply))}
    for uid in existing - recipients:
        conn.execute("DELETE FROM mentions WHERE parent_id=? AND reply_id=? AND recipient=?", (parent,reply,uid))
    for uid in recipients - existing:
        conn.execute("INSERT INTO mentions(parent_id,reply_id,recipient) VALUES(?,?,?)",(parent,reply,uid))


UNREAD_MENTIONS = """SELECT n.id,n.parent_id,n.reply_id,m.conversation_id,u.display_name AS author
            FROM mentions n JOIN messages m ON m.id=n.parent_id
            JOIN conversation_access a ON a.conversation_id=m.conversation_id AND a.user_id=n.recipient
            LEFT JOIN thread_replies r ON r.id=n.reply_id JOIN users u ON u.id=coalesce(r.author_id,m.sender_id)
            WHERE a.workspace_id=? AND n.recipient=? AND n.seen=0 AND NOT EXISTS(
                SELECT 1 FROM hidden_content h WHERE h.user_id=n.recipient AND
                ((n.reply_id=0 AND h.kind='messages' AND h.item_id=m.id) OR
                 (h.kind='thread_replies' AND h.item_id=n.reply_id)))
            ORDER BY n.id DESC"""


def mention_inbox(db, wid, uid):
    with transaction(db, writing=False) as conn:
        require_active_member(conn,wid,uid)
        rows = conn.execute(UNREAD_MENTIONS,(wid,uid))
        return {"items":list(map(dict,rows))}


def send_message(db_path, wid, cid, uid, key, body):
    with write(db_path) as conn:
        require_active_member(conn, wid, uid)
        require_access(conn, wid, cid, uid)
        row = find_message(conn, wid, cid, uid, key)
        created = row is None
        if created:
            insert_message(conn, wid, cid, uid, key, body)
            row = find_message(conn, wid, cid, uid, key)
            sync_mentions(conn,cid,uid,row["id"],0,body)
        elif row["body"] != body:
            raise ApiError(409, "CLIENT_MESSAGE_ID_CONFLICT", "같은 요청 키에 다른 본문이 있습니다.")
        visible_content(conn,uid)
        displayed = conn.execute("SELECT body FROM visible_messages WHERE id=?",(row["id"],)).fetchone()
        return created, {
            "id": row["id"], "conversation_id": cid,
            "sender": {"id": uid, "display_name": row["display_name"]},
            "body": displayed["body"], "client_message_id": key,
            "created_at": row["created_at"].replace(" ", "T") + "Z",
        }


def insert_channel(conn, wid, uid, name, visibility):
    kind = {"private": "private_channel", "public": "public_channel"}[visibility]
    return conn.execute("""
        INSERT INTO conversations(workspace_id, created_by, kind, name)
        VALUES (?, ?, ?, ?) RETURNING id, kind, name
    """, (wid, uid, kind, name)).fetchone()


def create_channel(db_path, wid, uid, name, visibility):
    with write(db_path) as conn:
        require_active_member(conn, wid, uid)
        row = insert_channel(conn, wid, uid, name, visibility)
        return {**dict(row), "visibility": visibility,
                "my_role": "manager" if visibility == "private" else None}


def set_channel_alias(db_path, wid, cid, uid, name):
    if not isinstance(name, str) or len(name.strip()) > 80 or any(ord(c) < 32 for c in name):
        raise invalid("채널 이름은 줄바꿈 없이 80자 이내로 입력하세요.")
    name = name.strip()
    with write(db_path) as conn:
        require_active_member(conn, wid, uid)
        require_access(conn, wid, cid, uid)
        channel = conn.execute(
            "SELECT kind,name FROM conversations WHERE workspace_id=? AND id=?", (wid, cid)
        ).fetchone()
        if channel["kind"] == "direct":
            raise not_found()
        if not name or name == channel["name"]:
            conn.execute("DELETE FROM channel_aliases WHERE conversation_id=? AND user_id=?", (cid, uid))
            name = ""
        else:
            conn.execute("""
                INSERT INTO channel_aliases(conversation_id,user_id,name) VALUES(?,?,?)
                ON CONFLICT(conversation_id,user_id) DO UPDATE SET name=excluded.name
            """, (cid, uid, name))
        return {"id": cid, "name": name or channel["name"],
                "original_name": channel["name"], "personal_name": name}


def is_workspace_admin(conn, wid, uid):
    return conn.execute("""SELECT 1 FROM workspace_admins a JOIN workspace_members m
        USING(workspace_id,user_id) WHERE workspace_id=? AND user_id=? AND m.status='active'""",
        (wid,uid)).fetchone() is not None


def require_channel_manager(conn, wid, cid, uid, *, removal=False):
    require_access(conn, wid, cid, uid)
    if conn.execute("SELECT 1 FROM personal_conversations WHERE conversation_id=?", (cid,)).fetchone():
        raise ApiError(422, "PERSONAL_CONVERSATION", "나와의 대화에는 다른 사람을 초대하거나 멤버를 변경할 수 없습니다.")
    channel = conn.execute("""
        SELECT c.kind, m.role FROM conversations AS c
        LEFT JOIN private_channel_members AS m
          ON m.conversation_id=c.id AND m.user_id=?
        WHERE c.workspace_id=? AND c.id=?
    """, (uid, wid, cid)).fetchone()
    if channel["kind"] == "direct":
        raise not_found()
    if channel["kind"] == "public_channel":
        if removal:
            raise ApiError(422, "REMOVAL_NOT_SUPPORTED", "비공개 채널에서만 멤버를 제외할 수 있습니다.")
        raise ApiError(422, "INVITATION_NOT_SUPPORTED", "공개 채널에는 초대가 필요하지 않습니다.")
    if channel["role"] != "manager" and not is_workspace_admin(conn,wid,uid):
        raise ApiError(403, "CHANNEL_MANAGER_REQUIRED", "채널 관리자 권한이 필요합니다.")


def removable_members(db_path, wid, cid, uid):
    with transaction(db_path, writing=False) as conn:
        require_active_member(conn, wid, uid)
        require_channel_manager(conn, wid, cid, uid, removal=True)
        rows = conn.execute("""
            SELECT u.id, u.display_name
            FROM private_channel_members AS m JOIN users AS u ON u.id=m.user_id
            WHERE m.workspace_id=? AND m.conversation_id=? AND m.role='member'
            ORDER BY u.display_name, u.id
        """, (wid, cid))
        return {"items": [dict(row) for row in rows]}


def remove_member(db_path, wid, cid, uid, member_id):
    with write(db_path) as conn:
        require_active_member(conn, wid, uid)
        require_channel_manager(conn, wid, cid, uid, removal=True)
        removed = conn.execute("""
            DELETE FROM private_channel_members
            WHERE workspace_id=? AND conversation_id=? AND user_id=? AND role='member'
        """, (wid, cid, member_id))
        if not removed.rowcount:
            raise not_found()
        return {"removed_id": member_id}


def find_or_insert_invitation(conn, wid, cid, uid, invitee):
    member = conn.execute("""
        SELECT 1 FROM private_channel_members WHERE conversation_id=? AND user_id=?
    """, (cid, invitee)).fetchone()
    if member:
        raise ApiError(409, "ALREADY_CHANNEL_MEMBER", "이미 채널 멤버입니다.")
    existing = conn.execute("""
        SELECT id, conversation_id, invitee_id, inviter_id, status FROM channel_invitations
        WHERE workspace_id=? AND conversation_id=? AND invitee_id=? AND status='pending'
    """, (wid, cid, invitee)).fetchone()
    if existing:
        return False, dict(existing)
    row = conn.execute("""
        INSERT INTO channel_invitations(workspace_id, conversation_id, inviter_id, invitee_id)
        VALUES (?, ?, ?, ?) RETURNING id, conversation_id, invitee_id, inviter_id, status
    """, (wid, cid, uid, invitee)).fetchone()
    return True, dict(row)


def invite_member(db_path, wid, cid, uid, invitee):
    with write(db_path) as conn:
        require_active_member(conn, wid, uid)
        require_channel_manager(conn, wid, cid, uid)
        require_active_member(conn, wid, invitee)
        return find_or_insert_invitation(conn, wid, cid, uid, invitee)


def find_or_insert_dm(conn, wid, uid, peer):
    low, high = sorted((uid, peer))
    row = conn.execute("""
        SELECT id FROM conversations WHERE workspace_id=? AND kind='direct'
          AND dm_user_low_id=? AND dm_user_high_id=?
    """, (wid, low, high)).fetchone()
    if row:
        return False, row["id"]
    row = conn.execute("""
        INSERT INTO conversations(workspace_id, created_by, kind, dm_user_low_id, dm_user_high_id)
        VALUES (?, ?, 'direct', ?, ?) RETURNING id
    """, (wid, uid, low, high)).fetchone()
    return True, row["id"]


def open_dm(db_path, wid, uid, peer):
    with write(db_path) as conn:
        require_active_member(conn, wid, uid)
        if uid == peer:
            raise ApiError(422, "SELF_DM_NOT_ALLOWED", "자기 자신과의 DM은 열 수 없습니다.")
        require_active_member(conn, wid, peer)
        created, cid = find_or_insert_dm(conn, wid, uid, peer)
        user = conn.execute("SELECT id, display_name FROM users WHERE id=?", (peer,)).fetchone()
        return created, {"id": cid, "kind": "direct", "peer": dict(user)}


def visible_content(conn, uid):
    """Project edits and viewer-specific tombstones consistently across read APIs."""
    conn.create_function("viewer_id", 0, lambda: uid)
    for table, columns in (
        ("messages", "workspace_id,conversation_id,sender_id,client_message_id"),
        ("thread_replies", "parent_id,author_id,request_key"),
    ):
        conn.execute(f"""CREATE TEMP VIEW IF NOT EXISTS visible_{table} AS
            SELECT t.id,t.created_at,{columns},
             CASE WHEN h.item_id IS NOT NULL THEN '나에게서 삭제한 메시지입니다.'
                  WHEN c.item_id IS NOT NULL AND c.body IS NULL THEN '삭제된 메시지입니다.'
                  ELSE coalesce(c.body,t.body) END AS body,
             (h.item_id IS NOT NULL OR (c.item_id IS NOT NULL AND c.body IS NULL)) AS removed,
             (h.item_id IS NOT NULL OR c.item_id IS NOT NULL) AS changed
            FROM {table} t LEFT JOIN content_changes c ON c.kind='{table}' AND c.item_id=t.id
            LEFT JOIN hidden_content h ON h.kind='{table}' AND h.item_id=t.id AND h.user_id=viewer_id()""")


def modify_content(db, wid, cid, item_id, uid, kind, action, data):
    with write(db) as conn:
        require_access(conn,wid,cid,uid)
        visible_content(conn,uid)
        source = ("visible_messages t" if kind == "messages" else
                  "visible_thread_replies t JOIN messages m ON m.id=t.parent_id")
        author = "sender_id" if kind == "messages" else "author_id"
        row = conn.execute(f"""SELECT t.{author} AS author,t.removed,
            julianday('now') <= julianday(t.created_at,'+5 minutes') AS in_window
            FROM {source} WHERE t.id=? AND conversation_id=?""",(item_id,cid)).fetchone()
        if row is None:
            raise not_found()
        if action == "hide":
            conn.execute("INSERT OR IGNORE INTO hidden_content VALUES(?,?,?)",(uid,kind,item_id))
            return {}
        if row["author"] != uid:
            raise ApiError(403,"NOT_AUTHOR","작성자만 변경할 수 있습니다.")
        if row["removed"]:
            raise ApiError(409,"MESSAGE_REMOVED","이미 삭제된 메시지입니다.")
        if action == "delete" and not row["in_window"]:
            raise ApiError(403,"DELETE_EXPIRED","보낸 뒤 5분이 지나 모두에게서 삭제할 수 없습니다.")
        body = data.get("body")
        if action == "edit" and (not isinstance(body,str) or not body.strip() or len(body)>4000):
            raise invalid("메시지는 1~4000자로 입력하세요.")
        conn.execute("""INSERT INTO content_changes VALUES(?,?,?) ON CONFLICT(kind,item_id)
            DO UPDATE SET body=excluded.body""",(kind,item_id,body))
        parent = item_id if kind=="messages" else conn.execute("SELECT parent_id FROM thread_replies WHERE id=?", (item_id,)).fetchone()[0]
        sync_mentions(conn,cid,uid,parent,0 if kind=="messages" else item_id,body)
        return {}


def message_page(conn, wid, cid, uid, limit, before_id=None, after_id=None):
    # Only these fixed SQL fragments enter the query. All request values are bound.
    visible_content(conn,uid)
    window = ""
    order = "DESC"
    params = [uid, wid, cid]
    if before_id is not None:
        window = "AND m.id < ?"
        params.append(before_id)
    elif after_id is not None:
        window = "AND m.id > ?"
        order = "ASC"
        params.append(after_id)
    rows = conn.execute(f"""
        SELECT m.id, m.conversation_id, m.sender_id, u.display_name, m.body, m.created_at,m.removed,m.client_message_id, f.filename, f.media_type, f.size
        FROM visible_messages AS m LEFT JOIN attachments f ON f.message_id=m.id AND NOT m.removed JOIN users AS u ON u.id=m.sender_id
        JOIN conversation_access AS a ON a.workspace_id=m.workspace_id
          AND a.conversation_id=m.conversation_id AND a.user_id=?
        WHERE m.workspace_id=? AND m.conversation_id=? {window}
        ORDER BY m.id {order} LIMIT ?
    """, (*params, limit + 1)).fetchall()
    page = rows[:limit]
    if order == "DESC":
        page.reverse()
    items = [{"id": r["id"], "conversation_id": cid, "body": r["body"],
              "sender": {"id": r["sender_id"], "display_name": r["display_name"]},
              "created_at": r["created_at"].replace(" ", "T") + "Z"} for r in page]
    for item,row in zip(items,page):
        if row["filename"] is not None:
            item["attachment"]={k:row[k] for k in ("filename","media_type","size")}
            batch=re.fullmatch(r"album-([0-9a-f]{32})-[0-9]+",row["client_message_id"])
            if batch:
                item["attachment"]["batch_id"]=batch[1]
    visible={item["id"]:item for item,row in zip(items,page) if not row["removed"] and row["client_message_id"].startswith("bundle-")}
    if visible:
        marks=','.join('?' for _ in visible)
        for file in conn.execute(f"""SELECT message_id,position,filename,media_type,size FROM album_files
                    WHERE message_id IN ({marks}) ORDER BY message_id,position""",tuple(visible)):
            visible[file["message_id"]].setdefault("attachment",{}).setdefault("files",[]).append(
                {k:file[k] for k in ("position","filename","media_type","size")})
    return {"items": items, "has_more": len(rows) > limit}


def search_messages(db_path, wid, uid, query):
    params = parse_qsl(query, keep_blank_values=True)
    options = dict(params)
    if len(params) != len(options) or options.keys() - {"q", "before_id", "cursor", "conversation_id", "mine"}:
        raise invalid("검색 조건을 확인하세요.")
    keyword = options.get("q", "").strip()
    if not 1 <= len(keyword) <= 4000:
        raise invalid("검색어를 입력하세요.")
    before = options.get("before_id")
    if before is not None and (not re.fullmatch(ID, before) or int(before) > MAX_ID):
        raise invalid("검색 위치를 확인하세요.")
    cursor = options.get("cursor")
    stamp, entry_kind, entry_id = None, "", 0
    if cursor is not None:
        match = re.fullmatch(r"(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})[|](message|reply)[|]" + ID, cursor)
        if before or not match or int(match[3]) > MAX_ID:
            raise invalid("검색 위치를 확인하세요.")
        stamp, entry_kind, entry_id = match[1], match[2], int(match[3])
    room = options.get("conversation_id")
    if room is not None and (not re.fullmatch(ID, room) or int(room) > MAX_ID):
        raise invalid("대화 범위를 확인하세요.")
    mine = options.get("mine", "0")
    if mine not in ("0", "1"):
        raise invalid("작성자 조건을 확인하세요.")
    with transaction(db_path, writing=False) as conn:
        visible_content(conn,uid)
        require_active_member(conn, wid, uid)
        rows = conn.execute("""
            WITH permitted AS (
                SELECT c.id AS conversation_id,c.kind,coalesce(alias.name,c.name,peer.display_name) AS conversation_name
                FROM conversation_access a JOIN conversations c ON c.id=a.conversation_id
                LEFT JOIN channel_aliases alias ON alias.conversation_id=c.id AND alias.user_id=a.user_id
                LEFT JOIN users peer ON c.kind='direct' AND peer.id=CASE
                    WHEN c.dm_user_low_id=a.user_id THEN c.dm_user_high_id ELSE c.dm_user_low_id END
                WHERE a.workspace_id=:wid AND a.user_id=:uid AND (:room IS NULL OR c.id=:room)
            ), entries AS (
                SELECT p.*,m.id,m.id AS parent_id,'message' AS entry_kind,m.body,m.created_at,m.sender_id
                FROM permitted p JOIN visible_messages m ON m.conversation_id=p.conversation_id
                WHERE NOT m.removed
                UNION ALL
                SELECT p.*,r.id,m.id,'reply',r.body,r.created_at,r.author_id
                FROM permitted p JOIN visible_messages m ON m.conversation_id=p.conversation_id
                JOIN visible_thread_replies r ON r.parent_id=m.id WHERE NOT r.removed
            )
            SELECT e.*,u.display_name AS sender FROM entries e JOIN users u ON u.id=e.sender_id
            WHERE (:mine='0' OR e.sender_id=:uid) AND instr(lower(e.body),lower(:keyword))>0
              AND (:before IS NULL OR e.parent_id<:before)
              AND (:stamp IS NULL OR (e.created_at,e.entry_kind,e.id)<(:stamp,:entry_kind,:entry_id))
            ORDER BY e.created_at DESC,e.entry_kind DESC,e.id DESC LIMIT 31
        """, dict(wid=wid,uid=uid,room=room,mine=mine,keyword=keyword,before=int(before) if before else None,
                  stamp=stamp,entry_kind=entry_kind,entry_id=entry_id)).fetchall()
        items = [dict(row) for row in rows[:30]]
        next_cursor = None
        if len(rows)>30:
            last = items[-1]
            next_cursor = f"{last['created_at']}|{last['entry_kind']}|{last['id']}"
        return {"items": items, "has_more": next_cursor is not None, "next_cursor": next_cursor}


REACTIONS = ("👍", "❤️", "🎉", "👀")


def thread(db, wid, cid, mid, uid, action=None, data=None):
    with transaction(db, writing=action is not None) as conn:
        visible_content(conn,uid)
        require_access(conn, wid, cid, uid)
        parent = conn.execute("""SELECT m.body, m.sender_id AS author_id, u.display_name AS author FROM visible_messages m
            JOIN users u ON u.id=m.sender_id WHERE m.id=? AND m.conversation_id=?""", (mid, cid)).fetchone()
        if parent is None:
            raise not_found()
        if action == "thread-read":
            last = user_id(data["reply_id"])
            if not conn.execute("SELECT 1 FROM thread_replies WHERE id=? AND parent_id=?", (last,mid)).fetchone():
                raise not_found()
            conn.execute("""INSERT INTO thread_reads(user_id,parent_id,last_reply_id) VALUES(?,?,?)
                ON CONFLICT(user_id,parent_id) DO UPDATE SET last_reply_id=max(last_reply_id,excluded.last_reply_id)""",
                (uid,mid,last))
            return 200, {}
        if action == "reply":
            body, key = data["body"], data["key"]
            if not isinstance(body, str) or not body.strip() or len(body)>4000 or not isinstance(key,str) or not 1<=len(key)<=128:
                raise invalid("답장 내용과 요청 키를 확인하세요.")
            args = (mid, uid, key)
            prior = conn.execute("SELECT body FROM thread_replies WHERE parent_id=? AND author_id=? AND request_key=?", args).fetchone()
            if prior and prior["body"] != body:
                raise ApiError(409, "KEY_CONFLICT", "요청 키가 이미 사용되었습니다.")
            if not prior:
                inserted = conn.execute("INSERT INTO thread_replies(parent_id,author_id,request_key,body) VALUES(?,?,?,?)", (*args,body))
                sync_mentions(conn,cid,uid,mid,inserted.lastrowid,body)
            return (200 if prior else 201), {}
        if action == "reaction":
            emoji, enabled = data["emoji"], data["enabled"]
            if emoji not in REACTIONS or type(enabled) is not bool:
                raise invalid("반응을 확인하세요.")
            if enabled:
                conn.execute("INSERT OR IGNORE INTO message_reactions VALUES(?,?,?)", (mid,emoji,uid))
            else:
                conn.execute("DELETE FROM message_reactions WHERE parent_id=? AND emoji=? AND user_id=?", (mid,emoji,uid))
            return 200, {}
        replies = conn.execute("""SELECT r.id,r.body,r.created_at,r.author_id,u.display_name AS author FROM visible_thread_replies r
            JOIN users u ON u.id=r.author_id WHERE parent_id=? ORDER BY r.id""", (mid,))
        reactions = conn.execute("""SELECT emoji,count(*) AS total,max(user_id=?) AS mine
            FROM message_reactions WHERE parent_id=? GROUP BY emoji""", (uid,mid))
        return 200, {"parent":dict(parent), "replies":list(map(dict,replies)), "reactions":list(map(dict,reactions))}


def inline_activity(db, wid, cid, uid):
    with transaction(db, writing=False) as conn:
        visible_content(conn,uid)
        require_access(conn, wid, cid, uid)
        replies = conn.execute("""SELECT r.parent_id,r.id,r.body,r.removed,r.created_at,r.author_id,u.display_name AS author
            FROM visible_thread_replies r JOIN visible_messages m ON m.id=r.parent_id
            JOIN users u ON u.id=r.author_id WHERE m.conversation_id=? ORDER BY r.id""", (cid,))
        result = {"replies": list(map(dict, replies))}
        result["changes"] = list(map(dict,conn.execute("""SELECT id,body,removed FROM visible_messages
            WHERE conversation_id=? AND changed""",(cid,))))
        for table, key, join in (
            ("message_reactions", "parent_id", "JOIN visible_messages m ON m.id=a.parent_id"),
            ("reply_reactions", "reply_id", "JOIN visible_thread_replies r ON r.id=a.reply_id JOIN visible_messages m ON m.id=r.parent_id"),
        ):
            rows = conn.execute(f"""SELECT a.{key} AS id,a.emoji,count(*) AS total,max(a.user_id=?) AS mine
                FROM {table} a {join} WHERE m.conversation_id=? GROUP BY a.{key},a.emoji""", (uid,cid))
            result[table] = list(map(dict, rows))
        return result


def unread_threads(db, wid, uid):
    with transaction(db, writing=False) as conn:
        visible_content(conn,uid)
        require_active_member(conn, wid, uid)
        rows = conn.execute("""
            SELECT m.id, m.conversation_id, substr(m.body,1,80) AS preview, count(*) AS unread
            FROM conversation_access a
            JOIN visible_messages m ON m.conversation_id=a.conversation_id
            JOIN visible_thread_replies r ON r.parent_id=m.id
            LEFT JOIN thread_reads t ON t.parent_id=m.id AND t.user_id=a.user_id
            WHERE a.workspace_id=? AND a.user_id=? AND r.author_id<>a.user_id
              AND r.id>coalesce(t.last_reply_id,0)
              AND (m.sender_id=a.user_id OR EXISTS (
                  SELECT 1 FROM thread_replies mine WHERE mine.parent_id=m.id
                  AND mine.author_id=a.user_id AND mine.id<r.id))
            GROUP BY m.id ORDER BY max(r.id) DESC
        """, (wid,uid))
        return {"items": [dict(row) for row in rows]}


def change_mark(db, wid, cid, mid, uid, kind, enabled):
    with write(db) as conn:
        require_access(conn, wid, cid, uid)
        if not conn.execute("SELECT 1 FROM messages WHERE id=? AND conversation_id=?", (mid, cid)).fetchone():
            raise not_found()
        if kind == "saved":
            if enabled:
                conn.execute("INSERT OR IGNORE INTO saved_messages VALUES(?,?)", (uid, mid))
            else:
                conn.execute("DELETE FROM saved_messages WHERE user_id=? AND message_id=?", (uid, mid))
        elif enabled:
            conn.execute("INSERT OR IGNORE INTO pinned_messages VALUES(?)", (mid,))
        else:
            conn.execute("DELETE FROM pinned_messages WHERE message_id=?", (mid,))
        return {"enabled": enabled}


def marked_messages(db, wid, uid, cid=None):
    with transaction(db, writing=False) as conn:
        visible_content(conn,uid)
        require_active_member(conn, wid, uid)
        if cid is None:
            source = "saved_messages mark"
            condition = "mark.user_id=?"
            owner = uid
        else:
            require_access(conn, wid, cid, uid)
            source = "pinned_messages mark"
            condition = "m.conversation_id=?"
            owner = cid
        rows = conn.execute(f"""
            SELECT m.id, m.conversation_id, m.body, m.created_at, u.display_name AS sender,
                   c.kind, coalesce(alias.name, c.name, peer.display_name) AS conversation_name
            FROM {source} JOIN visible_messages m ON m.id=mark.message_id
            JOIN conversation_access a ON a.conversation_id=m.conversation_id
            JOIN conversations c ON c.id=m.conversation_id
            LEFT JOIN channel_aliases alias ON alias.conversation_id=c.id AND alias.user_id=a.user_id
            JOIN users u ON u.id=m.sender_id
            LEFT JOIN users peer ON c.kind='direct' AND peer.id=CASE
                WHEN c.dm_user_low_id=a.user_id THEN c.dm_user_high_id ELSE c.dm_user_low_id END
            WHERE a.workspace_id=? AND a.user_id=? AND {condition} AND NOT m.removed
            ORDER BY m.id DESC
        """, (wid, uid, owner))
        return {"items": [dict(row) for row in rows]}


def pending_invitations(conn, wid, uid):
    rows = conn.execute("""
        SELECT i.id, i.conversation_id, c.name, i.inviter_id, u.display_name,
               i.status, i.created_at
        FROM channel_invitations AS i
        JOIN conversations AS c ON c.workspace_id=i.workspace_id AND c.id=i.conversation_id
        JOIN users AS u ON u.id=i.inviter_id
        WHERE i.workspace_id=? AND i.invitee_id=? AND i.status='pending'
        ORDER BY i.id DESC
    """, (wid, uid))
    return [
        {"id": row["id"], "channel": {"id": row["conversation_id"], "name": row["name"]},
         "inviter": {"id": row["inviter_id"], "display_name": row["display_name"]},
         "status": row["status"], "created_at": row["created_at"].replace(" ", "T") + "Z"}
        for row in rows
    ]


def accessible_conversations(conn, wid, uid):
    admin=is_workspace_admin(conn,wid,uid)
    rows = conn.execute("""
        SELECT c.id, c.kind, c.name,alias.name AS personal_name,c.created_by,
               EXISTS(SELECT 1 FROM personal_conversations p WHERE p.conversation_id=c.id) AS is_personal,
               EXISTS(SELECT 1 FROM channel_visibility_editors e WHERE e.conversation_id=c.id AND e.user_id=a.user_id) AS editor, m.role, peer.id AS peer_id, peer.display_name,
               COALESCE(r.last_read_id, 0) AS last_read_id,
               (SELECT count(*) FROM conversation_access ca WHERE ca.conversation_id=c.id) AS member_count,
               (SELECT count(*) FROM messages AS msg WHERE msg.conversation_id=c.id
                 AND msg.id>COALESCE(r.last_read_id, 0) AND msg.sender_id<>a.user_id) AS unread_count
        FROM conversation_access AS a
        JOIN conversations AS c ON c.workspace_id=a.workspace_id AND c.id=a.conversation_id
        LEFT JOIN channel_aliases AS alias ON alias.conversation_id=c.id AND alias.user_id=a.user_id
        LEFT JOIN private_channel_members AS m
          ON m.conversation_id=c.id AND m.user_id=a.user_id
        LEFT JOIN conversation_reads AS r ON r.conversation_id=c.id AND r.user_id=a.user_id
        LEFT JOIN users AS peer ON c.kind='direct' AND peer.id =
            CASE WHEN c.dm_user_low_id=a.user_id THEN c.dm_user_high_id ELSE c.dm_user_low_id END
        WHERE a.workspace_id=? AND a.user_id=?
        ORDER BY c.id
    """, (wid, uid))
    items = []
    for row in rows:
        item = {"id": row["id"], "kind": row["kind"], "is_personal": bool(row["is_personal"]), "last_read_id": row["last_read_id"],
                "member_count": row["member_count"], "unread_count": row["unread_count"]}
        if row["kind"] == "direct":
            item["peer"] = {"id": row["peer_id"], "display_name": row["display_name"]}
        else:
            item.update(name=row["personal_name"] or row["name"], original_name=row["name"],
                        personal_name=row["personal_name"] or "",
                        can_change_visibility=bool(admin or row["editor"] or row["created_by"]==uid), my_role="manager" if admin and row["kind"]=="private_channel" else row["role"],
                        visibility="private" if row["kind"] == "private_channel" else "public")
        items.append(item)
    return items


def mark_read(db_path, wid, cid, uid, message_id):
    with write(db_path) as conn:
        require_active_member(conn, wid, uid)
        require_access(conn, wid, cid, uid)
        message = conn.execute("""
            SELECT 1 FROM messages WHERE workspace_id=? AND conversation_id=? AND id=?
        """, (wid, cid, message_id)).fetchone()
        if message is None:
            raise not_found()
        row = conn.execute("""
            INSERT INTO conversation_reads(conversation_id, user_id, last_read_id) VALUES(?,?,?)
            ON CONFLICT(conversation_id, user_id) DO UPDATE
            SET last_read_id=max(conversation_reads.last_read_id, excluded.last_read_id)
            RETURNING last_read_id
        """, (cid, uid, message_id)).fetchone()
        return {"last_read_id": row["last_read_id"]}


def list_invitations(db_path, wid, uid):
    with transaction(db_path, writing=False) as conn:
        require_active_member(conn, wid, uid)
        return {"items": pending_invitations(conn, wid, uid)}


def list_conversations(db_path, wid, uid):
    with transaction(db_path, writing=False) as conn:
        require_active_member(conn, wid, uid)
        return {"items": accessible_conversations(conn, wid, uid), "latest_note": conn.execute("SELECT coalesce(max(n.id),0) FROM notes n JOIN note_recipients r ON r.note_id=n.id WHERE n.workspace_id=? AND r.recipient_id=?",(wid,uid)).fetchone()[0], "unread_notes": unread_note_count(conn,wid,uid)}


def list_messages(db_path, wid, cid, uid, **pagination):
    with transaction(db_path, writing=False) as conn:
        require_active_member(conn, wid, uid)
        require_access(conn, wid, cid, uid)
        page = message_page(conn, wid, cid, uid, **pagination)
        if pagination.get('after_id') == 0:
            from messenger_ai import unread_snapshot
            page['unread_snapshot'] = unread_snapshot(conn, wid, cid, uid)
        return page


MAX_ID = 2**63 - 1
ID = r"([1-9][0-9]{0,18})"
PREFIX = "/api/workspaces/" + ID + "/"


def invalid(message):
    return ApiError(422, "VALIDATION_ERROR", message)


def fields(raw_body, *names):
    try:
        data = json.loads(raw_body)
    except (UnicodeError, ValueError):
        raise ApiError(400, "INVALID_JSON", "요청 JSON을 읽을 수 없습니다.")
    if not isinstance(data, dict) or set(data) != set(names):
        raise invalid("요청 필드를 확인하세요: " + ", ".join(names))
    return data


def user_id(value):
    if type(value) is not int or not 1 <= value <= MAX_ID:
        raise invalid("직원 ID는 양의 정수여야 합니다.")
    return value


def page_options(query):
    options = {"limit": 50}
    seen = set()
    for key, value in parse_qsl(query, keep_blank_values=True):
        if key in seen or key not in ("limit", "before_id", "after_id"):
            raise invalid("조회 조건을 확인하세요.")
        if not re.fullmatch(r"[0-9]{1,19}", value):
            raise invalid("조회 조건에는 정수가 필요합니다.")
        options[key] = int(value)
        seen.add(key)
    if {"before_id", "after_id"} <= seen or not 1 <= options["limit"] <= 100:
        raise invalid("커서는 하나만, limit은 1~100으로 지정하세요.")
    if any(v > MAX_ID for v in options.values()):
        raise invalid("커서 범위를 확인하세요.")
    return options


def resource_ids(pattern, path):
    match = re.fullmatch(PREFIX + pattern, path)
    if match:
        ids = tuple(map(int, match.groups()))
        if max(ids) > MAX_ID:
            raise not_found()
        return ids
    return None


def validate_note(data, uid, attachments):
    body, key, recipients = data["body"],data["key"],data["recipients"]
    if not isinstance(body,str) or (not body.strip() and not attachments) or len(body)>4000:
        raise invalid("쪽지는 1~4,000자로 입력해 주세요.")
    if not isinstance(key,str) or not 1 <= len(key) <= 128:
        raise invalid("요청 키를 확인하세요.")
    if not isinstance(recipients,list) or not recipients:
        raise invalid("받는 직원을 선택하세요.")
    if attachments and not body.strip():
        body = "첨부 파일"
    targets = {user_id(value) for value in recipients}
    if uid in targets:
        raise invalid("다른 직원을 선택하세요.")
    return body, key, targets


def send_note(db, wid, uid, data, attachments=()):
    body, key, targets = validate_note(data, uid, attachments)
    with write(db) as conn:
        require_active_member(conn,wid,uid)
        prior = conn.execute("SELECT id,body FROM notes WHERE workspace_id=? AND sender_id=? AND request_key=?",
                             (wid,uid,key)).fetchone()
        if prior:
            saved = {row[0] for row in conn.execute("SELECT recipient_id FROM note_recipients WHERE note_id=?",(prior["id"],))}
            stored = [tuple(row) for row in conn.execute("SELECT filename,digest FROM note_files WHERE note_id=? ORDER BY id",(prior["id"],))]
            if prior["body"] != body or targets != saved or stored != [(name,digest) for name,digest,_ in attachments]:
                raise ApiError(409,"KEY_CONFLICT","다른 쪽지에 사용된 요청 키입니다.")
            return 200, {"id":prior["id"]}
        for recipient in targets:
            require_active_member(conn,wid,recipient)
        nid = conn.execute("INSERT INTO notes(workspace_id,sender_id,request_key,body) VALUES(?,?,?,?)",
                           (wid,uid,key,body)).lastrowid
        conn.executemany("INSERT INTO note_files(note_id,filename,digest,content) VALUES(?,?,?,?)",
                         ((nid,name,digest,data) for name,digest,data in attachments))
        conn.executemany("INSERT INTO note_recipients VALUES(?,?)",((nid,r) for r in targets))
        conn.executemany("INSERT INTO unread_notes(recipient_id,note_id) VALUES(?,?)",((r,nid) for r in targets))
        return 201, {"id":nid}


def unread_note_count(conn,wid,uid):
    return conn.execute("""SELECT count(*) FROM unread_notes r JOIN notes n ON n.id=r.note_id
        WHERE r.recipient_id=? AND n.workspace_id=?""",(uid,wid)).fetchone()[0]


def read_note(db,wid,nid,uid):
    with write(db) as conn:
        require_active_member(conn,wid,uid)
        if not conn.execute("""SELECT 1 FROM note_recipients r JOIN notes n ON n.id=r.note_id
                WHERE n.workspace_id=? AND r.note_id=? AND r.recipient_id=?""",(wid,nid,uid)).fetchone():
            raise not_found()
        conn.execute("DELETE FROM unread_notes WHERE recipient_id=? AND note_id=?",(uid,nid))
        return {"unread_notes":unread_note_count(conn,wid,uid)}


def note_page(db,wid,uid,sent,query):
    before = MAX_ID
    if query:
        match = re.fullmatch("before=("+ID+")",query)
        if not match or int(match[1])>MAX_ID:
            raise invalid("쪽지 목록 위치를 확인하세요.")
        before = int(match[1])
    with transaction(db,writing=False) as conn:
        require_active_member(conn,wid,uid)
        scope = "n.sender_id=?" if sent else "EXISTS(SELECT 1 FROM note_recipients r WHERE r.note_id=n.id AND r.recipient_id=?)"
        rows = conn.execute(f"""SELECT n.id,n.body,n.created_at,n.sender_id,u.display_name AS sender,
            EXISTS(SELECT 1 FROM unread_notes ur WHERE ur.recipient_id=? AND ur.note_id=n.id) AS unread
            FROM notes n JOIN users u ON u.id=n.sender_id
            WHERE n.workspace_id=? AND {scope} AND n.id<? ORDER BY n.id DESC LIMIT 31""",(uid,wid,uid,before)).fetchall()
        items = [dict(row) for row in rows[:30]]
        if items:
            by_id = {item["id"]:item for item in items}
            for item in items:
                item["recipients"] = []
                item["files"] = []
            marks = ",".join("?" for _ in items)
            for fid,nid,name,size in conn.execute(f"SELECT id,note_id,filename,length(content) FROM note_files WHERE note_id IN ({marks}) ORDER BY id",tuple(by_id)):
                by_id[nid]["files"].append(dict(id=fid,name=name,size=size))
            for nid,name in conn.execute(f"""SELECT r.note_id,u.display_name FROM note_recipients r
                JOIN users u ON u.id=r.recipient_id WHERE r.note_id IN ({marks}) ORDER BY u.display_name,u.id""",tuple(by_id)):
                by_id[nid]["recipients"].append(name)
        return {"items":items,"next":items[-1]["id"] if len(rows)>30 else None}


def dispatch(method, db_path, target, session, csrf_header, raw_body, node_backend=None):
    if session is None:
        raise ApiError(401, "AUTH_REQUIRED", "로그인이 필요합니다.")
    uid = session.user_id
    path, _, query = target.partition("?")
    message_path = "conversations/" + ID + "/messages/" + ID
    if method == "GET":
        from messenger_features import handle_get
        feature = handle_get(db_path, path, query, uid, node_backend=node_backend)
        if feature is not None:
            return feature
        if ids := resource_ids("my-profile/details",path):
            with transaction(db_path,writing=False) as conn:
                require_active_member(conn,ids[0],uid)
                row=conn.execute("""SELECT u.id,u.display_name,p.phone,p.email,p.job,p.department,p.portrait
                    FROM users u LEFT JOIN employee_profiles p ON p.user_id=u.id WHERE u.id=?""",(uid,)).fetchone()
                return 200,dict(row,is_self=True)
        for box in ("inbox","sent"):
            if ids := resource_ids("notes/"+box,path):
                return 200,note_page(db_path,ids[0],uid,box=="sent",query)
        if ids := resource_ids("conversations/"+ID+"/members/"+ID, path):
            wid,cid,person=ids
            with transaction(db_path,writing=False) as conn:
                require_access(conn,wid,cid,uid)
                require_access(conn,wid,cid,person)
                row=conn.execute("""SELECT u.id,u.display_name,p.phone,p.email,p.job,p.department,p.portrait
                    FROM users u LEFT JOIN employee_profiles p ON p.user_id=u.id WHERE u.id=?""",(person,)).fetchone()
                return 200,dict(row,is_self=uid==person)
        if ids := resource_ids("conversations/" + ID + "/members", path):
            with transaction(db_path, writing=False) as conn:
                require_access(conn, *ids, uid)
                rows = conn.execute("""
                    SELECT u.id,u.display_name, p.phone,p.email,p.job,p.department
                    FROM conversation_access a JOIN users u ON u.id=a.user_id
                    LEFT JOIN employee_profiles p ON p.user_id=u.id
                    WHERE a.workspace_id=? AND a.conversation_id=?
                    ORDER BY u.display_name,u.id
                """, ids)
                return 200, {"items": [dict(row, is_self=row["id"] == uid) for row in rows]}
        if ids := resource_ids("conversations/" + ID + "/activity", path):
            if node_backend:
                return node_backend.call("activity", wid=ids[0], cid=ids[1], uid=uid)
            return 200, inline_activity(db_path, *ids, uid)
        if ids := resource_ids("mentions", path):
            return 200, mention_inbox(db_path,ids[0],uid)
        if ids := resource_ids("unread-threads", path):
            return 200, unread_threads(db_path, ids[0], uid)
        if ids := resource_ids("conversations/" + ID + "/thread-counts", path):
            with transaction(db_path, writing=False) as conn:
                require_access(conn, *ids, uid)
                counts = conn.execute("""SELECT m.id,count(*) FROM messages m
                    JOIN thread_replies r ON r.parent_id=m.id WHERE m.conversation_id=? GROUP BY m.id""", (ids[1],))
                return 200, dict(counts)
        if ids := resource_ids(message_path + "/thread", path):
            if node_backend:
                return node_backend.call("thread", wid=ids[0], cid=ids[1], mid=ids[2], uid=uid)
            return thread(db_path, *ids, uid)
        if ids := resource_ids("saved", path):
            return 200, marked_messages(db_path, ids[0], uid)
        if ids := resource_ids("conversations/" + ID + "/pins", path):
            return 200, marked_messages(db_path, ids[0], uid, ids[1])
        if ids := resource_ids("search", path):
            return 200, search_messages(db_path, *ids, uid, query)
        if ids := resource_ids("channels/" + ID + "/removable-members", path):
            if query or raw_body:
                raise invalid("목록 조회에는 쿼리나 본문을 보내지 마세요.")
            return 200, removable_members(db_path, *ids, uid)
        for path_name, service in (("invitations", list_invitations),
                                   ("conversations", list_conversations)):
            ids = resource_ids(path_name, path)
            if ids:
                if query or raw_body:
                    raise invalid("목록 조회에는 쿼리나 본문을 보내지 마세요.")
                return 200, service(db_path, ids[0], uid)
        ids = resource_ids("conversations/" + ID + "/messages", path)
        if not ids:
            raise not_found()
        if raw_body:
            raise invalid("조회 요청에는 본문을 보내지 마세요.")
        pagination = page_options(query)
        if node_backend:
            result = node_backend.call("history", wid=ids[0], cid=ids[1], uid=uid, **pagination)
            if result is not None:
                status, page = result
                if status == 200 and "snapshot_bounds" in page:
                    from messenger_ai import sign_snapshot
                    bounds = page.pop("snapshot_bounds")
                    page["unread_snapshot"] = {"count": bounds["count"], "token":
                        sign_snapshot(*ids, uid, bounds["after"], bounds["through"])}
                return status, page
        return 200, list_messages(db_path, *ids, uid, **pagination)
    if not csrf_header or not hmac.compare_digest(csrf_header.encode(), session.csrf_token.encode()):
        raise ApiError(403, "CSRF_CHECK_FAILED", "요청을 확인할 수 없습니다.")
    from messenger_features import handle_post
    feature = handle_post(db_path, path, uid, raw_body, node_backend=node_backend)
    if feature is not None:
        return feature
    if ids := resource_ids("notes/"+ID+"/read",path):
        return 200,read_note(db_path,*ids,uid)
    if ids := resource_ids("notes",path):
        return send_note(db_path,ids[0],uid,fields(raw_body,"recipients","body","key"))
    if ids := resource_ids("mentions/read-all",path):
        through=fields(raw_body,"through")["through"]
        if type(through) is not int or not 1<=through<=MAX_ID:
            raise invalid("멘션 번호를 확인하세요.")
        with write(db_path) as conn:
            require_active_member(conn,ids[0],uid)
            conn.execute("UPDATE mentions SET seen=1 WHERE id<=? AND id IN (SELECT id FROM ("+
                         UNREAD_MENTIONS+"))",(through,ids[0],uid))
        return 200,{}
    if ids := resource_ids("mentions/"+ID+"/read",path):
        wid,nid=ids
        with write(db_path) as conn:
            row=conn.execute("""SELECT m.conversation_id FROM mentions n JOIN messages m ON m.id=n.parent_id
                WHERE n.id=? AND n.recipient=?""",(nid,uid)).fetchone()
            if not row:
                raise not_found()
            require_access(conn,wid,row[0],uid)
            conn.execute("UPDATE mentions SET seen=1 WHERE id=? AND recipient=?",(nid,uid))
        return 200, {}
    for entity, kind in (("messages","messages"),("replies","thread_replies")):
        for operation in ("edit","hide","delete"):
            if ids := resource_ids("conversations/"+ID+"/"+entity+"/"+ID+"/"+operation,path):
                data = fields(raw_body,"body") if operation=="edit" else fields(raw_body)
                if node_backend:
                    return node_backend.call("changeContent", wid=ids[0], cid=ids[1], id=ids[2], uid=uid,
                                             kind=kind, action=operation, body=data.get("body"))
                return 200, modify_content(db_path,*ids,uid,kind,operation,data)
    if ids := resource_ids("conversations/" + ID + "/replies/" + ID + "/reaction", path):
        wid,cid,rid = ids
        data = fields(raw_body, "emoji", "enabled")
        emoji,enabled = data["emoji"],data["enabled"]
        if not isinstance(emoji,str) or emoji not in REACTIONS or type(enabled) is not bool:
            raise invalid("반응을 확인하세요.")
        if node_backend:
            return node_backend.call("thread", wid=wid, cid=cid, mid=rid, uid=uid, action="reply-reaction", data=data)
        with write(db_path) as conn:
            require_access(conn,wid,cid,uid)
            if not conn.execute("""SELECT 1 FROM thread_replies r JOIN messages m ON m.id=r.parent_id
                    WHERE r.id=? AND m.conversation_id=?""",(rid,cid)).fetchone():
                raise not_found()
            if enabled:
                conn.execute("INSERT OR IGNORE INTO reply_reactions VALUES(?,?,?)",(rid,emoji,uid))
            else:
                conn.execute("DELETE FROM reply_reactions WHERE reply_id=? AND emoji=? AND user_id=?",(rid,emoji,uid))
        return 200, {}
    if ids := resource_ids("my-profile/details", path):
        data=fields(raw_body,"display_name","department","job","email","phone","portrait")
        for key,limit in (("display_name",32),("department",100),("job",100),("email",254),("phone",40),("portrait",50000)):
            if not isinstance(data[key],str) or len(data[key])>limit:
                raise invalid("프로필 입력값을 확인하세요.")
            data[key]=data[key].strip()
        if not data["display_name"] or (data["portrait"] and not re.fullmatch(r"data:image/jpeg;base64,/9j/[A-Za-z0-9+/]*={0,2}",data["portrait"])):
            raise invalid("이름과 증명사진을 확인하세요.")
        with write(db_path) as conn:
            require_active_member(conn,ids[0],uid)
            if conn.execute("SELECT 1 FROM users WHERE id<>? AND (display_name=? OR login_id=?)",(uid,data["display_name"],data["display_name"])).fetchone():
                raise invalid("이미 사용 중인 이름입니다.")
            conn.execute("UPDATE users SET display_name=? WHERE id=?",(data["display_name"],uid))
            conn.execute("""INSERT INTO employee_profiles(user_id,department,job,email,phone,portrait)
                VALUES(:uid,:department,:job,:email,:phone,:portrait) ON CONFLICT(user_id) DO UPDATE SET
                department=excluded.department,job=excluded.job,email=excluded.email,phone=excluded.phone,portrait=excluded.portrait""",dict(data,uid=uid))
        return 200,{}
    if ids := resource_ids("my-profile", path):
        profile = fields(raw_body, "phone", "email", "job")
        for key, limit in (("phone", 40), ("email", 254), ("job", 100)):
            if not isinstance(profile[key], str) or len(profile[key]) > limit:
                raise invalid("프로필 입력값을 확인하세요.")
        with write(db_path) as conn:
            require_active_member(conn, ids[0], uid)
            conn.execute("""INSERT INTO employee_profiles(user_id,phone,email,job) VALUES(?,?,?,?)
                ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone,email=excluded.email,job=excluded.job""",
                (uid, profile["phone"].strip(), profile["email"].strip(), profile["job"].strip()))
        return 200, {}
    for action, names in (("thread-read", ("reply_id",)), ("reply", ("body","key")), ("reaction", ("emoji","enabled"))):
        if ids := resource_ids(message_path + "/" + action, path):
            data = fields(raw_body,*names)
            if node_backend:
                if action == "thread-read":
                    user_id(data["reply_id"])
                return node_backend.call("thread", wid=ids[0], cid=ids[1], mid=ids[2], uid=uid, action=action, data=data)
            return thread(db_path, *ids, uid, action, data)
    for kind in ("saved", "pins"):
        if ids := resource_ids("conversations/" + ID + "/messages/" + ID + "/" + kind, path):
            enabled = fields(raw_body, "enabled")["enabled"]
            if type(enabled) is not bool:
                raise invalid("설정 값을 확인하세요.")
            return 200, change_mark(db_path, *ids, uid, kind, enabled)
    if ids := resource_ids("conversations/" + ID + "/read", path):
        value = fields(raw_body, "message_id")["message_id"]
        if type(value) is not int or not 1 <= value <= MAX_ID:
            raise invalid("메시지 ID를 확인하세요.")
        if node_backend:
            result = node_backend.call("markRead", wid=ids[0], cid=ids[1], uid=uid, mid=value)
            if result is not None:
                return result
        return 200, mark_read(db_path, *ids, uid, value)
    if ids := resource_ids("channels/" + ID + "/my-name", path):
        name = fields(raw_body, "name")["name"]
        return 200, set_channel_alias(db_path, *ids, uid, name)
    if ids := resource_ids("channels/"+ID+"/visibility",path):
        wid,cid=ids
        visibility=fields(raw_body,"visibility")["visibility"]
        if visibility not in ("public","private"):raise invalid("공개 범위를 확인하세요.")
        kind=visibility+"_channel"
        with write(db_path) as conn:
            require_access(conn,wid,cid,uid)
            if conn.execute("SELECT 1 FROM personal_conversations WHERE conversation_id=?", (cid,)).fetchone():
                raise ApiError(422,"PERSONAL_CONVERSATION","나와의 대화는 공개 범위를 변경할 수 없습니다.")
            row=conn.execute("SELECT kind,created_by FROM conversations WHERE workspace_id=? AND id=?",ids).fetchone()
            editor=conn.execute("SELECT 1 FROM channel_visibility_editors WHERE conversation_id=? AND user_id=?",(cid,uid)).fetchone()
            if row["kind"]=="direct" or (row["created_by"]!=uid and not editor and not is_workspace_admin(conn,wid,uid)):
                raise ApiError(403,"CHANNEL_OWNER_REQUIRED","채널 개설자와 지정된 담당자만 공개 범위를 변경할 수 있습니다.")
            if row["kind"]!=kind:
                conn.execute("UPDATE conversations SET kind=? WHERE workspace_id=? AND id=?",(kind,wid,cid))
                if visibility=="private":
                    conn.execute("""INSERT OR IGNORE INTO private_channel_members(workspace_id,conversation_id,user_id,role)
                        VALUES(?,?,?,'manager')""",(wid,cid,row['created_by']))
                else:
                    conn.execute("""UPDATE channel_invitations SET status='revoked',resolved_at=CURRENT_TIMESTAMP
                        WHERE workspace_id=? AND conversation_id=? AND status='pending'""",ids)
        return 200,{}
    if ids := resource_ids("channels/" + ID + "/delete", path):
        fields(raw_body)
        wid,cid=ids
        with write(db_path) as conn:
            require_channel_manager(conn,wid,cid,uid)
            conn.execute("""UPDATE channel_invitations SET status='revoked',resolved_at=CURRENT_TIMESTAMP
                        WHERE workspace_id=? AND conversation_id=? AND status='pending'""",ids)
            conn.execute("DELETE FROM channel_visibility_editors WHERE conversation_id=?",(cid,))
            conn.execute("DELETE FROM private_channel_members WHERE workspace_id=? AND conversation_id=?",ids)
        return 200, {}
    if ids := resource_ids("channels/" + ID + "/remove-member", path):
        member_id = user_id(fields(raw_body, "member_id")["member_id"])
        return 200, remove_member(db_path, *ids, uid, member_id)
    if ids := resource_ids("channels", path):
        try:
            data = fields(raw_body, "name", "visibility")
        except ApiError:
            data = dict(fields(raw_body,"name"),visibility="private")
        name, visibility = data["name"], data["visibility"]
        if not isinstance(name, str) or not name.strip() or visibility not in ("public", "private"):
            raise invalid("채널 이름과 공개 범위를 확인하세요.")
        if node_backend:
            return node_backend.call("createChannel", wid=ids[0], uid=uid, name=name.strip(), visibility=visibility)
        return 201, create_channel(db_path, *ids, uid, name.strip(), visibility)
    if ids := resource_ids("channels/" + ID + "/invitations", path):
        invitee = user_id(fields(raw_body, "invitee_id")["invitee_id"])
        created, result = invite_member(db_path, *ids, uid, invitee)
    elif ids := resource_ids("direct-conversations", path):
        peer = user_id(fields(raw_body, "peer_id")["peer_id"])
        if node_backend:
            return node_backend.call("openDirect", wid=ids[0], uid=uid, peer=peer)
        created, result = open_dm(db_path, *ids, uid, peer)
    elif ids := resource_ids("invitations/" + ID + "/accept", path):
        if raw_body:
            raise invalid("수락 요청에는 본문을 보내지 마세요.")
        return 200, accept_invitation(db_path, *ids, uid)
    elif ids := resource_ids("conversations/" + ID + "/messages", path):
        data = fields(raw_body, "body", "client_message_id")
        body, key = data["body"], data["client_message_id"]
        if not isinstance(body, str) or not body.strip() or len(body) > 4000:
            raise invalid("메시지는 1~4,000자로 입력해 주세요.")
        if not isinstance(key, str) or not key.strip():
            raise invalid("요청 키가 필요합니다.")
        if node_backend:
            result = node_backend.call("send", wid=ids[0], cid=ids[1], uid=uid, key=key, body=body)
            if result is not None:
                return result
        created, result = send_message(db_path, *ids, uid, key, body)
    else:
        raise not_found()
    return (201 if created else 200), result


def handle(method, db_path, path, session, csrf_header=None, raw_body=b"", node_backend=None):
    try:
        return dispatch(method, db_path, path, session, csrf_header, raw_body, node_backend)
    except NodeUnavailable:
        return 503, {"error": {"code": "NODE_UNAVAILABLE", "message": "잠시 후 다시 시도해 주세요."}}
    except ApiError as error:
        return error.status, {"error": {"code": error.code, "message": str(error)}}
    except sqlite3.OperationalError as error:
        if (getattr(error, "sqlite_errorcode", 0) & 255) in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
            return 503, {"error": {"code": "DATABASE_BUSY", "message": "잠시 후 다시 시도해 주세요."}}
        raise


def route_post(db_path, path, session, csrf_header, raw_body=b"", *, node_backend=None):
    return handle("POST", db_path, path, session, csrf_header, raw_body, node_backend)


def route_get(db_path, path, session, *, node_backend=None):
    return handle("GET", db_path, path, session, node_backend=node_backend)
