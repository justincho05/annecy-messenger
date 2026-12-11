"""Optional messenger features; access checks use the same rules as chat messages."""
import os
import re
import time
from urllib.parse import parse_qsl

import messenger_api as api
import room_summaries as summaries
import chat_translation


def preferences(conn, uid):
    row = conn.execute("SELECT mode,quiet_until,sound FROM notification_preferences WHERE user_id=?", (uid,)).fetchone()
    result = dict(row) if row else {"mode": "all", "quiet_until": 0, "sound": 0}
    result["sound"] = bool(result["sound"])
    result["channels"] = {str(r[0]): r[1] for r in conn.execute(
        "SELECT conversation_id,mode FROM channel_notifications WHERE user_id=?", (uid,))}
    return result


def notification_page(db, wid, uid, query):
    values = parse_qsl(query, keep_blank_values=True)
    if len(values) > 1 or (values and (values[0][0] != "after" or not re.fullmatch(r"\d{1,18}", values[0][1]))):
        raise api.invalid("알림 조회 위치를 확인하세요.")
    with api.transaction(db, writing=False) as conn:
        api.require_active_member(conn, wid, uid)
        api.visible_content(conn, uid)
        settings = preferences(conn, uid)
        latest = conn.execute("SELECT coalesce(max(id),0) FROM messages WHERE workspace_id=?", (wid,)).fetchone()[0]
        if not values:
            return {"cursor": latest, "items": [], "preferences": settings}
        after = int(values[0][1])
        rows = conn.execute("""
            SELECT m.id,m.conversation_id,m.sender_id,u.display_name AS sender,m.body,
                   coalesce(alias.name,c.name,u.display_name) AS room_name,
                   coalesce(n.mode,?) AS mode,
                   EXISTS(SELECT 1 FROM mentions t WHERE t.parent_id=m.id AND t.reply_id=0 AND t.recipient=?) AS mentioned
            FROM visible_messages m JOIN conversation_access a
                ON a.conversation_id=m.conversation_id AND a.user_id=? AND a.workspace_id=?
            JOIN conversations c ON c.id=m.conversation_id JOIN users u ON u.id=m.sender_id
            LEFT JOIN channel_aliases alias ON alias.conversation_id=c.id AND alias.user_id=a.user_id
            LEFT JOIN channel_notifications n ON n.conversation_id=c.id AND n.user_id=a.user_id
            WHERE m.id>? AND NOT m.removed ORDER BY m.id LIMIT 100
        """, (settings["mode"], uid, uid, wid, after)).fetchall()
        cursor = rows[-1]["id"] if len(rows) == 100 else max(after, latest)
        paused = settings["quiet_until"] > int(time.time()) or settings["mode"] == "off"
        items = [] if paused else [dict(r) for r in rows if r["sender_id"] != uid and
                                  (r["mode"] == "all" or (r["mode"] == "mentions" and r["mentioned"]))]
        for item in items:
            item["body"] = item["body"][:160]
        return {"cursor": cursor, "items": items, "preferences": settings}


def live_conversation(db, wid, cid, uid):
    now = int(time.time())
    with api.transaction(db, writing=False) as conn:
        api.require_access(conn, wid, cid, uid)
        members = conn.execute("""
            SELECT u.id,u.display_name,coalesce(r.last_read_id,0) AS last_read_id,
                   CASE WHEN EXISTS(SELECT 1 FROM member_presence p WHERE p.workspace_id=? AND p.user_id=u.id
                                    AND p.last_seen>? AND p.active=1) THEN 'online'
                        WHEN EXISTS(SELECT 1 FROM member_presence p WHERE p.workspace_id=? AND p.user_id=u.id
                                    AND p.last_seen>?) THEN 'away' ELSE 'offline' END AS presence,
                   EXISTS(SELECT 1 FROM member_presence p WHERE p.conversation_id=? AND p.user_id=u.id
                          AND p.typing_until>? AND p.last_seen>? AND p.active=1) AS typing
            FROM conversation_access a JOIN users u ON u.id=a.user_id
            LEFT JOIN conversation_reads r ON r.conversation_id=a.conversation_id AND r.user_id=a.user_id
            WHERE a.workspace_id=? AND a.conversation_id=? ORDER BY u.display_name,u.id
        """, (wid, now-40, wid, now-90, cid, now, now-40, wid, cid))
        return {"me": uid, "members": [dict(r) for r in members]}


def media_page(db, wid, cid, uid, query):
    pairs = parse_qsl(query, keep_blank_values=True)
    options = dict(pairs)
    if len(options) != len(pairs) or options.keys() - {"type", "before"}:
        raise api.invalid("파일 조회 조건을 확인하세요.")
    kind = options.get("type", "all")
    if kind not in ("all", "image", "file"):
        raise api.invalid("파일 종류를 확인하세요.")
    before = options.get("before")
    if before and not re.fullmatch(r"[1-9]\d{0,17}:(?:-1|\d{1,6})", before):
        raise api.invalid("파일 조회 위치를 확인하세요.")
    mid, position = map(int, before.split(":")) if before else (api.MAX_ID, 1000000)
    with api.transaction(db, writing=False) as conn:
        api.require_access(conn, wid, cid, uid)
        api.visible_content(conn, uid)
        rows = conn.execute("""
            WITH files AS (
                SELECT message_id,-1 AS position,filename,media_type,size FROM attachments
                UNION ALL SELECT message_id,position,filename,media_type,size FROM album_files
            )
            SELECT f.*,m.created_at,u.display_name AS sender FROM files f
            JOIN visible_messages m ON m.id=f.message_id JOIN users u ON u.id=m.sender_id
            WHERE m.workspace_id=? AND m.conversation_id=? AND NOT m.removed
              AND (f.message_id,f.position)<(?,?)
              AND (?='all' OR (?='image' AND f.media_type LIKE 'image/%')
                   OR (?='file' AND f.media_type NOT LIKE 'image/%'))
            ORDER BY f.message_id DESC,f.position DESC LIMIT 31
        """, (wid, cid, mid, position, kind, kind, kind)).fetchall()
        items = [dict(r) for r in rows[:30]]
        for item in items:
            item["url"] = f"/api/workspaces/{wid}/conversations/{cid}/files/{item['message_id']}"
            if item["position"] >= 0:
                item["url"] += f"/{item['position']}"
        return {"items": items, "next": f"{items[-1]['message_id']}:{items[-1]['position']}" if len(rows)>30 else None}


def handle_get(db, path, query, uid):
    if ids := api.resource_ids("conversations/"+api.ID+"/summaries",path):
        return 200, summaries.history(db,*ids,uid)
    if ids := api.resource_ids("conversations/"+api.ID+"/summary-unread",path):
        return 200, summaries.snapshot(db,*ids,uid)
    if ids := api.resource_ids("notification-preferences", path):
        with api.transaction(db, writing=False) as conn:
            api.require_active_member(conn, ids[0], uid)
            return 200, preferences(conn, uid)
    if ids := api.resource_ids("notifications", path):
        return 200, notification_page(db, ids[0], uid, query)
    if ids := api.resource_ids("conversations/"+api.ID+"/live", path):
        return 200, live_conversation(db, *ids, uid)
    if ids := api.resource_ids("conversations/"+api.ID+"/media", path):
        return 200, media_page(db, *ids, uid, query)
    return None


def ask_bot(db, wid, uid, turns):
    with api.transaction(db, writing=False) as conn:
        api.require_active_member(conn, wid, uid)
        language = chat_translation.preference(conn, uid)
    if not isinstance(turns, list) or not 1 <= len(turns) <= 9 or len(turns) % 2 == 0:
        raise api.invalid("질문 형식을 확인하세요.")
    for index, turn in enumerate(turns):
        role = "user" if index % 2 == 0 else "assistant"
        if (not isinstance(turn, dict) or set(turn) != {"role", "content"} or turn["role"] != role
                or not isinstance(turn["content"], str) or not 1 <= len(turn["content"].strip()) <= 4000
                or len(turn["content"]) > 4000):
            raise api.invalid("질문은 1~4,000자로 입력해 주세요.")
    if not os.environ.get("OPENAI_API_KEY"):
        return {"mode": "demo", "answer": "테스트 응답입니다. GPT를 연결하면 이곳에서 질문에 답할 수 있어요."}
    try:
        from openai import OpenAI
        with OpenAI(timeout=60, max_retries=0) as client:
            response = client.responses.create(
                model=os.environ.get("OPENAI_BOT_MODEL") or os.environ.get("OPENAI_SUMMARY_MODEL","gpt-4.1-mini"),
                instructions=f"You are Annecy AI, a workplace assistant. Reply in {language} unless asked otherwise. "
                             "You only see this private bot chat and cannot read rooms or perform actions.",
                input=turns, store=False, max_output_tokens=900)
        answer = response.output_text.strip()
        if not answer:
            raise ValueError()
    except Exception:
        raise api.ApiError(503, "BOT_UNAVAILABLE", "GPT 응답을 받지 못했습니다. 다시 시도해 주세요.") from None
    with api.transaction(db, writing=False) as conn:
        api.require_active_member(conn, wid, uid)
    return {"mode": "gpt", "answer": answer}


def handle_post(db, path, uid, raw):
    if ids := api.resource_ids("ai-bot", path):
        return 200, ask_bot(db, *ids, uid, api.fields(raw,"turns")["turns"])
    if ids := api.resource_ids("notes/"+api.ID+"/translation",path):
        return 200, chat_translation.render_content(db, chat_translation.note_content, (*ids, uid))
    if ids := api.resource_ids("display-language",path):
        return 200, chat_translation.set_language(db,*ids,uid,api.fields(raw,"language")["language"])
    if ids := api.resource_ids("conversations/"+api.ID+"/translation",path):
        return 200, chat_translation.render(db,*ids,uid,api.fields(raw,"kind","id"))
    if ids := api.resource_ids("conversations/"+api.ID+"/summary-draft",path):
        return 200, summaries.draft(db,*ids,uid,api.fields(raw,"mode","start","end","keys"))
    if ids := api.resource_ids("conversations/"+api.ID+"/summaries",path):
        return 200, summaries.save(db,*ids,uid,api.fields(raw,"id","title","texts"))
    if ids := api.resource_ids("notification-preferences", path):
        data = api.fields(raw, "mode", "quiet_until", "sound")
        if (data["mode"] not in ("all", "mentions", "off") or type(data["quiet_until"]) is not int or
                not 0 <= data["quiet_until"] <= int(time.time())+86400*7 or type(data["sound"]) is not bool):
            raise api.invalid("알림 설정을 확인하세요.")
        with api.write(db) as conn:
            api.require_active_member(conn, ids[0], uid)
            conn.execute("""INSERT INTO notification_preferences VALUES(?,?,?,?) ON CONFLICT(user_id)
                DO UPDATE SET mode=excluded.mode,quiet_until=excluded.quiet_until,sound=excluded.sound""",
                         (uid, data["mode"], data["quiet_until"], int(data["sound"])))
            return 200, preferences(conn, uid)
    if ids := api.resource_ids("conversations/"+api.ID+"/notifications", path):
        mode = api.fields(raw, "mode")["mode"]
        if mode not in ("inherit", "all", "mentions", "off"):
            raise api.invalid("채널 알림 설정을 확인하세요.")
        with api.write(db) as conn:
            api.require_access(conn, *ids, uid)
            if mode == "inherit":
                conn.execute("DELETE FROM channel_notifications WHERE conversation_id=? AND user_id=?", (ids[1], uid))
            else:
                conn.execute("""INSERT INTO channel_notifications VALUES(?,?,?)
                    ON CONFLICT(conversation_id,user_id) DO UPDATE SET mode=excluded.mode""", (ids[1], uid, mode))
            return 200, preferences(conn, uid)
    if ids := api.resource_ids("presence", path):
        data = api.fields(raw, "client_id", "conversation_id", "active", "typing")
        client, cid = data["client_id"], data["conversation_id"]
        if (not isinstance(client,str) or not re.fullmatch(r"[a-zA-Z0-9-]{16,64}",client) or
                (cid is not None and (type(cid) is not int or not 1<=cid<=api.MAX_ID)) or
                type(data["active"]) is not bool or type(data["typing"]) is not bool):
            raise api.invalid("접속 상태를 확인하세요.")
        now = int(time.time())
        with api.write(db) as conn:
            api.require_active_member(conn, ids[0], uid)
            if cid is not None:
                api.require_access(conn, ids[0], cid, uid)
            conn.execute("DELETE FROM member_presence WHERE last_seen<?", (now-86400,))
            conn.execute("""INSERT INTO member_presence VALUES(?,?,?,?,?,?,?)
                ON CONFLICT(workspace_id,user_id,client_id) DO UPDATE SET
                last_seen=excluded.last_seen,active=excluded.active,
                conversation_id=excluded.conversation_id,typing_until=excluded.typing_until""",
                         (ids[0],uid,client,now,int(data["active"]),cid,
                          now+6 if cid and data["typing"] and data["active"] else 0))
        return 200, {}
    if ids := api.resource_ids("personal-conversation", path):
        api.fields(raw)
        with api.write(db) as conn:
            api.require_active_member(conn, ids[0], uid)
            row = conn.execute("SELECT conversation_id FROM personal_conversations WHERE workspace_id=? AND user_id=?", (ids[0],uid)).fetchone()
            if row:
                return 200, {"id":row[0]}
            channel = api.insert_channel(conn, ids[0], uid, "나와의 대화", "private")
            conn.execute("INSERT INTO personal_conversations VALUES(?,?,?)", (ids[0],uid,channel["id"]))
            return 201, {"id":channel["id"]}
    return None
