import json
import secrets
import shutil
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

import messenger_api as api
import server
from messenger_ai import read_snapshot


@unittest.skipUnless(shutil.which("node"), "Node.js 24 is required for the experimental backend")
class NodeChatFixture(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.source = Path(directory.name) / "legacy.sqlite3"
        self.db = Path(directory.name) / "copy.sqlite3"
        self.password = secrets.token_urlsafe(18)
        with patch.object(server, "DB", self.source):
            server.initialize()
        with closing(sqlite3.connect(self.source)) as db:
            for name in ("민", "An", "Jo"):
                salt = secrets.token_bytes(16)
                uid = db.execute("INSERT INTO users(login_id,display_name,password_hash) VALUES(?,?,?)",
                                 (name, name, salt.hex() + ":" + server.digest(self.password, salt))).lastrowid
                db.execute("INSERT INTO workspace_members VALUES(1,?,'active')", (uid,))
            db.commit()
        self.cid = api.open_dm(self.source, 1, 1, 2)[1]["id"]
        self.old_id = api.send_message(self.source, 1, self.cid, 1, "old", "이전 대화")[1]["id"]
        self.channel = api.create_channel(self.source, 1, 1, "공용", "public")["id"]
        with closing(sqlite3.connect(self.source)) as original, closing(sqlite3.connect(self.db)) as copy:
            original.backup(copy)
            self.original_dump = list(original.iterdump())
        patcher = patch.object(server, "DB", self.db)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.start_server()
        self.addCleanup(self.stop_server)
        self.root = "/api/workspaces/1"
        self.room = self.root + "/conversations/" + str(self.cid)

    def start_server(self):
        self.http = server.MessengerHTTPServer(("127.0.0.1", 0), server.Chat, use_node=True)
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.thread.start()

    def stop_server(self):
        self.http.shutdown()
        self.http.server_close()
        self.thread.join()
        with closing(sqlite3.connect(self.source)) as original:
            self.assertTrue(list(original.iterdump()) == self.original_dump, "Original database changed")

    def request(self, path, data=None, session=("", "")):
        cookie, csrf = session
        with closing(HTTPConnection("127.0.0.1", self.http.server_port, timeout=10)) as conn:
            conn.request("GET" if data is None else "POST", path,
                         None if data is None else json.dumps(data),
                         {"Content-Type": "application/json", "Cookie": cookie, "X-CSRF-Token": csrf})
            response = conn.getresponse()
            return response.status, json.load(response), response.getheader("Set-Cookie")

    def login(self, name):
        status, _, header = self.request("/login", {"name": name, "password": self.password})
        self.assertEqual(status, 200)
        cookie = header.split(";")[0]
        status, session, _ = self.request("/session", session=(cookie, ""))
        self.assertEqual(status, 200)
        return cookie, session["csrf"]


class NodeDirectChatTest(NodeChatFixture):
    def test_existing_accounts_exchange_and_reopen_direct_chat(self):
        one, two = self.login("민"), self.login("An")
        for actor, peer in ((one, 2), (two, 1)):
            status, direct, _ = self.request(self.root + "/direct-conversations", {"peer_id": peer}, actor)
            self.assertEqual((status, direct["id"]), (200, self.cid))
        status, page, _ = self.request(self.room + "/messages?after_id=0", session=two)
        self.assertEqual(status, 200)
        self.assertEqual([item["id"] for item in page["items"]], [self.old_id])
        snapshot = page["unread_snapshot"]
        self.assertEqual(snapshot["count"], 1)
        self.assertEqual(read_snapshot(snapshot["token"], 1, self.cid, 2), [0, self.old_id])
        msg = {"body": "@An 확인해 주세요", "client_message_id": "same-request"}
        with ThreadPoolExecutor(2) as pool:
            retries = list(pool.map(lambda _: self.request(self.room + "/messages", msg, one), range(2)))
        self.assertEqual(sorted(r[0] for r in retries), [200, 201])
        self.assertEqual(retries[0][1], retries[1][1])
        self.assertEqual(self.request(self.room + "/messages", dict(msg, body="다른 요청"), one)[0], 409)
        self.assertEqual(len(self.request(self.root + "/mentions", session=two)[1]["items"]), 1)
        status, reply, _ = self.request(self.room + "/messages", {"body": "Đã nhận", "client_message_id": "reply"}, two)
        self.assertEqual(status, 201)
        self.assertEqual(self.request(self.room + "/read", {"message_id": reply["id"]}, one)[1]["last_read_id"], reply["id"])
        self.assertEqual(self.request(self.room + "/read", {"message_id": self.old_id}, one)[1]["last_read_id"], reply["id"])
        self.assertEqual(self.request("/logout", {}, one)[0], 200)
        self.assertEqual(self.request("/session", session=one)[0], 401)
        again = self.login("민")
        page = self.request(self.room + "/messages?limit=2", session=again)[1]
        self.assertTrue(page["has_more"])
        self.assertEqual([m["body"] for m in page["items"]], [msg["body"], "Đã nhận"])
        self.assertEqual(page, api.list_messages(self.db, 1, self.cid, 1, limit=2))

    def test_authorization_and_legacy_history(self):
        one, two, third = self.login("민"), self.login("An"), self.login("Jo")
        self.assertEqual(self.request("/login", {"name": "민", "password": "incorrect"})[0], 403)
        self.assertEqual(self.request(self.room + "/messages")[0], 401)
        self.assertEqual(self.request(self.room + "/messages", session=third)[0], 404)
        msg = {"body": "확인", "client_message_id": "check"}
        self.assertEqual(self.request(self.room + "/messages", msg, third)[0], 404)
        self.assertEqual(self.request(self.room + "/messages", msg, (one[0], ""))[0], 403)
        self.assertEqual(self.request(self.root + "/direct-conversations", {"peer_id": 1}, one)[0], 422)
        self.assertEqual(self.request(self.root + "/direct-conversations", {"peer_id": 3}, one)[0], 201)
        self.assertEqual(self.request(self.root + "/conversations/" + str(self.channel) + "/messages", msg, one)[0], 201)
        with api.write(self.db) as db:
            db.execute("INSERT INTO hidden_content VALUES(2,'messages',?)", (self.old_id,))
            db.execute("INSERT INTO content_changes VALUES('messages',?,'수정됨')", (self.old_id,))
            api.insert_message(db, 1, self.cid, 1, "bundle-example", "첨부")
            mid = db.execute("SELECT max(id) FROM messages").fetchone()[0]
            db.execute("INSERT INTO album_files VALUES(?,0,'sample.txt','text/plain',1,'test',X'61')", (mid,))
        for uid, session in ((1, one), (2, two)):
            actual = self.request(self.room + "/messages?before_id=100", session=session)[1]
            self.assertEqual(actual, api.list_messages(self.db, 1, self.cid, uid, limit=50, before_id=100))
        with api.write(self.db) as db:
            db.execute("UPDATE workspace_members SET status='inactive' WHERE user_id=2")
        self.assertEqual(self.request("/login", {"name": "An", "password": self.password})[0], 403)
        self.assertEqual(self.request(self.room + "/messages", session=two)[0], 401)
