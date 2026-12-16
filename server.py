import hashlib
import hmac
import json
import os
import secrets
import re
from urllib.parse import quote, unquote
import sqlite3
import tempfile
import time
import argparse
from contextlib import closing
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from maintenance import ServerMaintenance
from migration_runner import apply_migrations
from node_bridge import NodeBackend, NodeUnavailable

from messenger_api import is_workspace_admin, send_note, ApiError, require_access, transaction, visible_content, insert_message, find_message, Session, route_get, route_post, write

ROOT = Path(__file__).resolve().parent
DB = Path(os.environ.get("CHAT_DB", ROOT / "workspace.sqlite3"))
INVITE = os.environ.get("CHAT_INVITE_CODE") or secrets.token_urlsafe(12)
os.umask(0o077)


class MessengerHTTPServer(ThreadingHTTPServer):
    # Allow simultaneous sends and sidebar polling to queue before accept().
    request_queue_size = 128

    def __init__(self, *args, use_node=False, **kwargs):
        self.node_backend = None
        super().__init__(*args, **kwargs)
        try:
            if use_node:
                self.node_backend = NodeBackend(DB)
            self.maintenance = ServerMaintenance(DB)
        except Exception:
            self.server_close()
            raise

    def server_close(self):
        if hasattr(self, "maintenance"):
            self.maintenance.stop()
        if self.node_backend is not None:
            self.node_backend.close()
            self.node_backend = None
        super().server_close()


def initialize():
    with closing(sqlite3.connect(DB)) as conn:
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE name='workspaces'").fetchone():
            conn.executescript((ROOT / "schema.sql").read_text())
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS channel_aliases(
                conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
                PRIMARY KEY(conversation_id,user_id));
            CREATE TABLE IF NOT EXISTS content_changes(
                kind TEXT NOT NULL, item_id INTEGER NOT NULL, body TEXT, PRIMARY KEY(kind,item_id));
            CREATE TABLE IF NOT EXISTS hidden_content(
                user_id INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL,item_id INTEGER NOT NULL,
                PRIMARY KEY(user_id,kind,item_id));
            CREATE TABLE IF NOT EXISTS attachments(
                message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
                filename TEXT NOT NULL, media_type TEXT NOT NULL, size INTEGER NOT NULL,
                digest TEXT NOT NULL, content BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS album_files(
                message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                position INTEGER NOT NULL, filename TEXT NOT NULL, media_type TEXT NOT NULL,
                size INTEGER NOT NULL, digest TEXT NOT NULL, content BLOB NOT NULL,
                PRIMARY KEY(message_id,position));
            CREATE TABLE IF NOT EXISTS notes(
                id INTEGER PRIMARY KEY, workspace_id INTEGER NOT NULL, sender_id INTEGER NOT NULL,
                request_key TEXT NOT NULL, body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(workspace_id,sender_id) REFERENCES workspace_members(workspace_id,user_id),
                UNIQUE(workspace_id,sender_id,request_key));
            CREATE TABLE IF NOT EXISTS note_files(
                id INTEGER PRIMARY KEY, note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                filename TEXT NOT NULL,digest TEXT NOT NULL,content BLOB NOT NULL);
            CREATE INDEX IF NOT EXISTS note_files_note ON note_files(note_id,id);
            CREATE TABLE IF NOT EXISTS note_recipients(
                note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                recipient_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(note_id,recipient_id));
            CREATE TABLE IF NOT EXISTS unread_notes(
                recipient_id INTEGER NOT NULL, note_id INTEGER NOT NULL,
                PRIMARY KEY(recipient_id,note_id),
                FOREIGN KEY(note_id,recipient_id) REFERENCES note_recipients(note_id,recipient_id) ON DELETE CASCADE);
            CREATE INDEX IF NOT EXISTS notes_inbox ON note_recipients(recipient_id,note_id);
            CREATE INDEX IF NOT EXISTS notes_sent ON notes(workspace_id,sender_id,id);
            CREATE TABLE IF NOT EXISTS employee_profiles (
                user_id INTEGER PRIMARY KEY REFERENCES users(id),
                phone TEXT NOT NULL, email TEXT NOT NULL, job TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS conversation_reads (
                conversation_id INTEGER NOT NULL REFERENCES conversations(id),
                user_id INTEGER NOT NULL REFERENCES users(id),
                last_read_id INTEGER NOT NULL REFERENCES messages(id),
                PRIMARY KEY (conversation_id, user_id)
            );
            CREATE TABLE IF NOT EXISTS saved_messages(
                user_id INTEGER NOT NULL REFERENCES users(id),
                message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                PRIMARY KEY(user_id,message_id));
            CREATE TABLE IF NOT EXISTS pinned_messages(
                message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE);
            CREATE TABLE IF NOT EXISTS thread_replies(
                id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES messages(id),
                author_id INTEGER NOT NULL REFERENCES users(id), request_key TEXT NOT NULL,
                body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(parent_id,author_id,request_key));
            CREATE TABLE IF NOT EXISTS reply_reactions(
                reply_id INTEGER NOT NULL REFERENCES thread_replies(id) ON DELETE CASCADE,
                emoji TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
                PRIMARY KEY(reply_id,emoji,user_id));
            CREATE TABLE IF NOT EXISTS mentions(
                id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER NOT NULL REFERENCES messages(id),
                reply_id INTEGER NOT NULL DEFAULT 0, recipient INTEGER NOT NULL REFERENCES users(id),
                seen INTEGER NOT NULL DEFAULT 0, UNIQUE(parent_id,reply_id,recipient));
            CREATE INDEX IF NOT EXISTS mention_inbox ON mentions(recipient,seen,id);
            CREATE TABLE IF NOT EXISTS thread_reads(
                user_id INTEGER NOT NULL REFERENCES users(id),
                parent_id INTEGER NOT NULL REFERENCES messages(id),
                last_reply_id INTEGER NOT NULL REFERENCES thread_replies(id),
                PRIMARY KEY(user_id,parent_id));
            CREATE INDEX IF NOT EXISTS reply_order ON thread_replies(parent_id,id);
            CREATE TABLE IF NOT EXISTS message_reactions(
                parent_id INTEGER NOT NULL REFERENCES messages(id), emoji TEXT NOT NULL,
                user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(parent_id,emoji,user_id));
            CREATE TABLE IF NOT EXISTS sessions(
                token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
                csrf TEXT NOT NULL, expires INTEGER NOT NULL);
            INSERT OR IGNORE INTO workspaces(id,name) VALUES(1,'팀 워크스페이스');
        """)
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='preserve_dm_kind'").fetchone():
            schema=(ROOT/"schema.sql").read_text()
            guards=schema[schema.index("CREATE TRIGGER preserve_conversation_identity"):schema.index("CREATE TRIGGER add_private_channel_creator")]
            conn.executescript("BEGIN IMMEDIATE; DROP TRIGGER IF EXISTS preserve_conversation_identity;"+guards+"COMMIT;")
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='channel_visibility_editors'").fetchone():
            schema=(ROOT/"schema.sql").read_text()
            access=schema[schema.index("CREATE TABLE channel_visibility_editors"):schema.index("CREATE TRIGGER check_conversation_creator")]
            conn.executescript("BEGIN IMMEDIATE; DROP VIEW conversation_access;"+access+"COMMIT;")
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_admins'").fetchone():
            schema=(ROOT/"schema.sql").read_text()
            migration=schema[schema.index("CREATE TABLE workspace_admins"):schema.index("CREATE TRIGGER resolve_invitation_once")]
            conn.executescript("BEGIN IMMEDIATE; DROP TRIGGER IF EXISTS check_invitation;"+migration+"COMMIT;")
        columns={r[1] for r in conn.execute("PRAGMA table_info(employee_profiles)")}
        for column in ("department","portrait"):
            if column not in columns:
                conn.execute(f"ALTER TABLE employee_profiles ADD COLUMN {column} TEXT NOT NULL DEFAULT ''")
        conn.commit()
        conn.executescript((ROOT / "feature_schema.sql").read_text(encoding="utf-8"))
        apply_migrations(conn, ROOT / "migrations")


def digest(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600000).hex()


MAX_FILE = 30 * 1024 * 1024
FILE_ROUTE = re.compile(r"/api/workspaces/1/conversations/([1-9][0-9]{0,17})/files(?:/([1-9][0-9]{0,17}))?")


def file_type(data):
    for signature, mime in ((b"\x89PNG\r\n\x1a\n","image/png"),(b"\xff\xd8\xff","image/jpeg"),
                            (b"GIF87a","image/gif"),(b"GIF89a","image/gif")):
        if data.startswith(signature):
            return mime
    if data[:4]==b"RIFF" and data[8:12]==b"WEBP":
        return "image/webp"
    if data[4:8]==b"ftyp" and data[8:12] in (b"isom",b"iso2",b"mp41",b"mp42",b"avc1",b"M4V "):
        return "video/mp4"
    if data.startswith(b"\x1a\x45\xdf\xa3") and b"webm" in data[:256]:
        return "video/webm"
    return "application/octet-stream"


class Chat(BaseHTTPRequestHandler):
    def reply(self, status, data, cookie=None, content_type=None):
        html = isinstance(data, bytes)
        body = data if html else json.dumps(data).encode()
        if getattr(self,"file_trace",None):
            print("upload-result",*self.file_trace,"status",status,"message",data.get("id") if isinstance(data,dict) else "-",flush=True)
        self.send_response(status)
        self.send_header("Content-Type", content_type or ("text/html; charset=utf-8" if html else "application/json"))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        if cookie is not None:
            secure = "; Secure" if os.environ.get("CHAT_SECURE_COOKIE") == "1" else ""
            self.send_header("Set-Cookie", f"chat={cookie}; HttpOnly; SameSite=Strict; Path=/{secure}")
        self.end_headers()
        self.wfile.write(body)

    def token(self):
        value = SimpleCookie(self.headers.get("Cookie", "")).get("chat")
        return value.value if value else ""

    def identity(self):
        with closing(sqlite3.connect(DB)) as conn:
            row = conn.execute("""
                SELECT s.user_id,s.csrf,u.display_name FROM sessions s JOIN users u ON u.id=s.user_id
                JOIN workspace_members w ON w.workspace_id=1 AND w.user_id=u.id
                WHERE s.token=? AND s.expires>? AND w.status='active'
            """, (self.token(), time.time())).fetchone()
        return (Session(row[0], row[1]), row[2]) if row else (None, None)

    def attachment(self, cid, mid=None, download=False, position=None):
        session,_ = self.identity()
        if not session:
            return self.reply(401,"로그인이 필요합니다.")
        uid = session.user_id
        try:
            if mid is None:
                if not hmac.compare_digest(self.headers.get("X-CSRF-Token","").encode(),session.csrf_token.encode()):
                    return self.reply(403,"세션을 확인하세요.")
                with transaction(DB,writing=False) as conn:
                    require_access(conn,1,cid,uid)
                if self.server.node_backend:
                    from node_file_http import upload
                    return upload(self, uid, cid=cid, max_file=MAX_FILE)
                return self.upload(cid,uid)
            if self.server.node_backend:
                from node_file_http import download as send_file
                return send_file(self, uid, cid=cid, mid=mid, position=position, attachment=download)
            with transaction(DB,writing=False) as conn:
                require_access(conn,1,cid,uid)
                visible_content(conn,uid)
                table="attachments" if position is None else "album_files"
                extra="" if position is None else " AND a.position=?"
                ids=(mid,) if position is None else (mid,position)
                row=conn.execute(f"""SELECT a.filename,a.media_type,a.size FROM {table} a
                    JOIN visible_messages m ON m.id=a.message_id
                    WHERE m.conversation_id=? AND m.id=? AND NOT m.removed{extra}""",(cid,*ids)).fetchone()
                if not row:
                    return self.reply(404,"파일을 찾을 수 없습니다.")
                name,mime,size=row
                start,end=0,size-1
                interval=self.headers.get("Range")
                if interval:
                    match=re.fullmatch(r"bytes=(\d{0,18})-(\d{0,18})",interval)
                    if match and any(match.groups()):
                        left,right=match.groups()
                        start=int(left) if left else max(0,size-int(right))
                        end=min(end,int(right)) if left and right else end
                    else:
                        start=size
                    if start>end:
                        self.send_response(416);self.send_header("Content-Range",f"bytes */{size}");self.end_headers();return
                self.send_response(206 if interval else 200)
                self.send_header("Content-Type",mime)
                self.send_header("X-Content-Type-Options","nosniff")
                self.send_header("Content-Security-Policy","sandbox; default-src 'none'")
                self.send_header("Cache-Control","private, no-store")
                disposition="attachment" if download or mime=="application/octet-stream" else "inline"
                self.send_header("Content-Disposition",disposition+"; filename*=UTF-8''"+quote(name,safe=""))
                self.send_header("Accept-Ranges","bytes")
                if interval:self.send_header("Content-Range",f"bytes {start}-{end}/{size}")
                self.send_header("Content-Length",str(end-start+1));self.end_headers()
                for pos in range(start,end+1,262144):
                    chunk=conn.execute(f"SELECT substr(content,?,?) FROM {table} a WHERE message_id=?{extra}",
                        (pos+1,min(262144,end-pos+1),*ids)).fetchone()[0]
                    self.wfile.write(chunk)
        except ApiError as error:
            self.reply(error.status,str(error))
        except (BrokenPipeError,ConnectionResetError):
            return

    def upload(self,cid,uid):
        length=self.headers.get("Content-Length","")
        if not re.fullmatch(r"[0-9]{1,18}",length):
            return self.reply(411,"파일 크기가 필요합니다.")
        size=int(length)
        if "X-Album-Metadata-Length" in self.headers:
            return self.upload_album(cid,uid,size)
        if size>MAX_FILE:
            return self.reply(413,"파일 한 개당 최대 30MB까지 보낼 수 있습니다.")
        name=unquote(self.headers.get("X-Filename","")).strip()
        key=self.headers.get("X-File-Key","")
        if not name or len(name)>255 or any(ord(c)<32 or c in "/\\" for c in name) or not re.fullmatch(r"[A-Za-z0-9-]{1,128}",key):
            return self.reply(422,"파일 이름과 요청 키를 확인하세요.")
        data=self.rfile.read(size)
        if len(data)!=size:
            return self.reply(400,"파일 전송이 중단되었습니다.")
        digest=hashlib.sha256(data).hexdigest()
        with write(DB) as conn:
            require_access(conn,1,cid,uid)
            prior=find_message(conn,1,cid,uid,key)
            if prior:
                row=conn.execute("SELECT filename,digest FROM attachments WHERE message_id=?",(prior["id"],)).fetchone()
                if not row or tuple(row)!=(name,digest):
                    return self.reply(409,"다른 파일에 사용한 요청 키입니다.")
                mid=prior["id"]
            else:
                insert_message(conn,1,cid,uid,key,name)
                mid=find_message(conn,1,cid,uid,key)["id"]
                conn.execute("INSERT INTO attachments VALUES(?,?,?,?,?,?)",(mid,name,file_type(data),size,digest,data))
        self.reply(200 if prior else 201,{"id":mid})

    def upload_album(self,cid,uid,length):
        key=self.headers.get("X-File-Key","")
        try:
            n=int(self.headers["X-Album-Metadata-Length"])
            if not re.fullmatch(r"bundle-[0-9a-f]{32}",key) or not 0<n<=min(length,1024*1024):
                raise ValueError()
            meta=json.loads(self.rfile.read(n))
            if not isinstance(meta,list) or len(meta)<2:
                raise ValueError()
            for name,size in meta:
                if not isinstance(name,str) or not name.strip() or len(name)>255 or any(ord(c)<32 or c in "/\\" for c in name):
                    raise ValueError()
                if type(size) is not int or not 0<=size<=MAX_FILE:
                    raise ValueError()
            if sum(size for _,size in meta)!=length-n:
                raise ValueError()
        except (ValueError,TypeError):
            return self.reply(422,"첨부 목록과 파일 크기를 확인하세요.")
        with tempfile.TemporaryFile() as spool:
            files=[]
            for name,size in meta:
                data=self.rfile.read(size)
                if len(data)!=size:
                    return self.reply(400,"파일 전송이 중단되었습니다.")
                mime=file_type(data)
                if mime.startswith("video/"):
                    return self.reply(422,"동영상은 한 개씩 보내 주세요.")
                files.append((name,mime,size,hashlib.sha256(data).hexdigest()))
                spool.write(data)
            spool.seek(0)
            with write(DB) as conn:
                require_access(conn,1,cid,uid)
                prior=find_message(conn,1,cid,uid,key)
                if prior:
                    mid=prior["id"]
                    saved=conn.execute("SELECT filename,media_type,size,digest FROM album_files WHERE message_id=? ORDER BY position",(mid,))
                    if list(map(tuple,saved))!=files:
                        return self.reply(409,"다른 첨부 묶음에 사용한 요청 키입니다.")
                else:
                    insert_message(conn,1,cid,uid,key,f"첨부 파일 {len(files)}개")
                    mid=find_message(conn,1,cid,uid,key)["id"]
                    for pos,file in enumerate(files):
                        conn.execute("INSERT INTO album_files VALUES(?,?,?,?,?,?,?)",
                                     (mid,pos,*file,spool.read(file[2])))
        return self.reply(200 if prior else 201,{"id":mid})

    def send_attached_note(self):
        session,_=self.identity()
        if not session or not hmac.compare_digest(session.csrf_token.encode(),self.headers.get("X-CSRF-Token","").encode()):
            return self.reply(403,"세션을 확인하세요.")
        if self.server.node_backend:
            from node_file_http import upload
            return upload(self, session.user_id, max_file=MAX_FILE)
        try:
            length=int(self.headers.get("Content-Length","0"))
            meta_size=int(self.headers.get("X-Note-Metadata-Length","0"))
            if not 0<meta_size<=65536 or not 0<=length-meta_size<=100*1024**2:
                return self.reply(413,"쪽지 첨부 합계는 100MB까지입니다.")
            data=json.loads(self.rfile.read(meta_size))
            files=data.pop("files")
            if not isinstance(files,list) or not 1<=len(files)<=100 or set(data)!={"body","key","recipients"}:
                raise ValueError()
            remaining=length-meta_size
            attachments=[]
            for file in files:
                name,size=file["name"],file["size"]
                if not isinstance(name,str) or not name.strip() or len(name)>255 or any(ord(c)<32 or c in "/\\" for c in name):
                    raise ValueError()
                if type(size) is not int or not 0<=size<=min(remaining,MAX_FILE):
                    return self.reply(413,"파일 한 개당 최대 30MB입니다.")
                content=self.rfile.read(size)
                if len(content)!=size:raise ValueError()
                attachments.append((name,hashlib.sha256(content).hexdigest(),content))
                remaining-=size
            if remaining:raise ValueError()
            return self.reply(*send_note(DB,1,session.user_id,data,attachments))
        except (ValueError,TypeError,KeyError,AttributeError):
            return self.reply(400,"첨부 파일 정보를 확인하세요.")
        except ApiError as err:
            return self.reply(err.status,str(err))

    def download_note_file(self,file_id):
        session,_=self.identity()
        if not session:return self.reply(401,"로그인이 필요합니다.")
        if self.server.node_backend:
            from node_file_http import download
            return download(self, session.user_id, note_file=file_id, attachment=True)
        with transaction(DB,writing=False) as conn:
            row=conn.execute("""SELECT f.filename,f.content FROM note_files f JOIN notes n ON n.id=f.note_id
                WHERE n.workspace_id=1 AND f.id=? AND (n.sender_id=? OR EXISTS(
                SELECT 1 FROM note_recipients r WHERE r.note_id=n.id AND r.recipient_id=?))""",
                (file_id,session.user_id,session.user_id)).fetchone()
            if not row:return self.reply(404,"파일을 찾을 수 없습니다.")
            name,content=row
        self.send_response(200)
        self.send_header("Content-Disposition","attachment; filename*=UTF-8''"+quote(name,safe=""))
        self.send_header("Content-Type","application/octet-stream")
        self.send_header("Cache-Control","private, no-store")
        self.send_header("Content-Length",str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        path,_,query=self.path.partition("?")
        if path == "/app-version":
            return self.reply(200, self.server.maintenance.version())
        if path == "/ui-language-data.js":
            from ui_locale import bootstrap
            session, _ = self.identity()
            return self.reply(200, bootstrap(DB, session), content_type="text/javascript; charset=utf-8")
        if path in ("/workspace-ui.css", "/ui-surfaces.css"):
            return self.reply(200, (ROOT / path[1:]).read_bytes(), content_type="text/css; charset=utf-8")
        bundled_assets = {
            "/assets/icons/lucide.svg": "image/svg+xml",
            "/assets/fonts/PretendardVariable.woff2": "font/woff2",
        }
        if path in bundled_assets:
            return self.reply(200, (ROOT / path[1:]).read_bytes(), content_type=bundled_assets[path])
        if path in ("/features.js", "/ui-icons.js", "/ai-features.js", "/ui-language.js", "/workspace-ui.js", "/ui-surfaces.js", "/directory-model.js", "/team-directory.js", "/ai-search.js", "/ui-links.js"):
            return self.reply(200, (ROOT/path[1:]).read_bytes(), content_type="text/javascript; charset=utf-8")
        note_file=re.fullmatch(r"/api/workspaces/1/note-files/([1-9][0-9]{0,17})",path)
        if note_file:return self.download_note_file(int(note_file[1]))
        member=re.fullmatch(r"/api/workspaces/1/conversations/([1-9][0-9]{0,17})/files/([1-9][0-9]{0,17})/([0-9]{1,9})",path)
        if member:return self.attachment(int(member[1]),int(member[2]),query=="download",int(member[3]))
        match=FILE_ROUTE.fullmatch(path)
        if match and match[2]:
            return self.attachment(int(match[1]),int(match[2]),query=="download")
        if path == "/":
            page=secrets.token_hex(4)
            print("page GET /",page,flush=True)
            return self.reply(200,(ROOT/"index.html").read_bytes().replace(b"TRACE_PAGE_ID",page.encode())
                              .replace(b"APP_VERSION",self.server.maintenance.version()["available"].encode()))
        session, name = self.identity()
        if self.path == "/session":
            if not session:
                return self.reply(401, "로그인이 필요합니다.")
            with closing(sqlite3.connect(DB)) as conn:
                peers = conn.execute("""
                    SELECT u.id,u.display_name FROM workspace_members w JOIN users u ON w.user_id=u.id
                    WHERE w.workspace_id=1 AND w.status='active' AND u.id<>? ORDER BY u.display_name
                """, (session.user_id,)).fetchall()
                login=conn.execute("SELECT login_id FROM users WHERE id=?",(session.user_id,)).fetchone()[0]
                admin=is_workspace_admin(conn,1,session.user_id)
            return self.reply(200, dict(id=session.user_id,workspace_admin=admin,me=name, login=login, csrf=session.csrf_token, peers=peers))
        self.reply(*route_get(DB, self.path, session, node_backend=self.server.node_backend))

    def do_POST(self):
        if self.path=="/api/workspaces/1/notes-with-files":return self.send_attached_note()
        match=FILE_ROUTE.fullmatch(self.path)
        if match and not match[2]:
            page=self.headers.get("X-Trace-Page","")
            self.file_trace=(page if re.fullmatch(r"[0-9a-f]{8}",page) else "-", "room",match[1], "request",secrets.token_hex(4))
            print("upload-arrived",*self.file_trace,flush=True)
            return self.attachment(int(match[1]))
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, "JSON 요청이 필요합니다.")
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 <= size <= 65536:
                raise ValueError()
            raw = self.rfile.read(size)
            if self.path in ("/login", "/join"):
                data = json.loads(raw)
                if not isinstance(data, dict) or any(not isinstance(v, str) for v in data.values()):
                    raise ValueError()
                return self.authenticate(data)
        except (ValueError, UnicodeError):
            return self.reply(400, "요청을 확인하세요.")
        session, _ = self.identity()
        csrf = self.headers.get("X-CSRF-Token", "")
        if self.path == "/logout":
            if not session or not hmac.compare_digest(session.csrf_token.encode(), csrf.encode()):
                return self.reply(403, "세션을 확인하세요.")
            with write(DB) as conn:
                conn.execute("DELETE FROM sessions WHERE token=?", (self.token(),))
            return self.reply(200, {}, "")
        self.reply(*route_post(DB, self.path, session, csrf, raw, node_backend=self.server.node_backend))

    def authenticate(self, data):
        name, pw = data.get("name", "").strip(), data.get("password", "")
        if self.path == "/login" and self.server.node_backend is not None:
            try:
                status, result = self.server.node_backend.call("login", name=name, password=pw)
            except NodeUnavailable:
                return self.reply(503, "잠시 후 다시 시도해 주세요.")
            if status == 200:
                return self.reply(200, {}, result)
            return self.reply(status, result)
        with write(DB) as conn:
            if self.path == "/join":
                if data.get("invite") != INVITE:
                    return self.reply(403, "초대 코드를 확인하세요.")
                if not 1 <= len(name) <= 32 or not 8 <= len(pw) <= 256:
                    return self.reply(422, "이름은 1~32자, 비밀번호는 8~256자로 입력하세요.")
                salt = secrets.token_bytes(16)
                try:
                    uid = conn.execute("INSERT INTO users(login_id,display_name,password_hash) VALUES(?,?,?)",
                                       (name, name, salt.hex()+":"+digest(pw,salt))).lastrowid
                except sqlite3.IntegrityError:
                    return self.reply(409, "이미 사용 중인 이름입니다.")
                conn.execute("INSERT INTO workspace_members VALUES(1,?,'active')", (uid,))
                if not conn.execute("SELECT 1 FROM conversations WHERE workspace_id=1").fetchone():
                    conn.executemany("INSERT INTO conversations(workspace_id,created_by,kind,name) VALUES(1,?,'private_channel',?)",
                                     [(uid, title) for title in ("팀-라운지","공지사항","프로젝트","디자인")])
            else:
                row = conn.execute("SELECT id,password_hash FROM users JOIN workspace_members ON user_id=id WHERE login_id=? AND workspace_id=1 AND status='active'", (name,)).fetchone()
                if not row:
                    return self.reply(403, "이름과 비밀번호를 확인하세요.")
                salt, expected = row[1].split(":")
                if not hmac.compare_digest(expected, digest(pw, bytes.fromhex(salt))):
                    return self.reply(403, "이름과 비밀번호를 확인하세요.")
                uid = row[0]
            token = secrets.token_urlsafe(32)
            conn.execute("INSERT INTO sessions VALUES(?,?,?,?)", (token, uid, secrets.token_urlsafe(32), int(time.time())+86400))
        self.reply(200, {}, token)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    from messenger_ai import load_local_settings
    parser = argparse.ArgumentParser()
    parser.add_argument("--node", action="store_true", help="Use Node.js 24+ for chat, file attachments, translations and summaries")
    args = parser.parse_args()
    load_local_settings(Path(__file__).resolve().parent)
    initialize()
    server = MessengerHTTPServer((os.environ.get("HOST", "0.0.0.0"), int(os.environ.get("PORT", "8766"))), Chat, use_node=args.node)
    print(f"가입 초대 코드 {INVITE} | 포트 {server.server_port}", flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()
