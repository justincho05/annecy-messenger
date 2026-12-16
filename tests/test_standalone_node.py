"""Drive the Node HTTP entry point against a backup created by the previous server."""
import json
import os
import re
import shutil
import sqlite3
import subprocess
import time
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import quote

import messenger_api as api
import test_node_channels as channels
import test_node_dm as direct


class StandaloneNodeTest(direct.NodeChatFixture):
    def start_server(self, **overrides):
        root = Path(__file__).resolve().parents[1]
        mock = (root / "tests" / "node_mock_provider.mjs").as_uri()
        env = dict(os.environ, HOST="127.0.0.1", PORT="0", CHAT_DB=str(self.db),
                   OPENAI_API_KEY="test-fixture", CHAT_AI_ENABLED="1", CHAT_INVITE_CODE="test-invite",
                   CHAT_BACKUP_ENABLED="0", CHAT_AI_DAILY_REQUEST_LIMIT="500", NODE_OPTIONS="--import=" + mock,
                   CHAT_TRANSLATION_GGUF="", PATH="")
        env.update(overrides)
        self.proc = subprocess.Popen([shutil.which("node"), "server.mjs"], cwd=root, env=env,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        line = self.proc.stdout.readline()
        if not line:
            self.fail("Startup failed: " + self.proc.stderr.read().decode("utf8", "replace"))
        self.http = SimpleNamespace(server_port=int(re.search(rb"(\d+)\s*$", line)[1]))

    def halt(self):
        self.proc.terminate()
        self.proc.wait(timeout=10)
        self.proc.stdout.close()
        self.proc.stderr.close()

    def stop_server(self):
        self.halt()
        with closing(sqlite3.connect(self.source)) as source:
            self.assertTrue(list(source.iterdump()) == self.original_dump, "Original database changed")

    def setUp(self):
        super().setUp()
        self.one, self.two = self.login("민"), self.login("An")
        self.channel_path = self.root + "/conversations/" + str(self.channel)

    binary = channels.NodeChannelsTest.binary
    test_authorization_and_legacy_history = direct.NodeDirectChatTest.test_authorization_and_legacy_history
    test_channel_files_old_new_album_range_and_notes = channels.NodeChannelsTest.test_channel_files_old_new_album_range_and_notes
    test_cached_translation_summaries_replies_and_permissions = channels.NodeChannelsTest.test_cached_translation_summaries_replies_and_permissions
    test_channel_reply_edit_and_reactions_match_python = channels.NodeChannelsTest.test_channel_reply_edit_and_reactions_match_python
    test_period_continuation_and_existing_python_cache = channels.NodeChannelsTest.test_period_continuation_and_existing_python_cache

    def test_poll_privacy_changes_and_channel_scope(self):
        path = self.channel_path + "/board"
        poll = dict(choices=["해안", "산", "기타"], multiple=True, anonymous=True, ends_at=None)
        post = dict(title="사진 검토", body="선호하는 사진", key="photo", poll=poll)
        status, record, _ = self.request(path, post, self.one)
        self.assertEqual(status, 201)
        self.assertEqual(self.request(path, post, self.one)[:2], (200, record))
        self.assertEqual(self.request(path, dict(post, poll=dict(poll, anonymous=False)), self.one)[0], 409)
        mid = record["id"]
        vote = "/%s/vote" % mid
        for picks in [[-1], [0, 0], [3], [True], ["1"]]:
            self.assertEqual(self.request(path+vote, dict(picks=picks), self.two)[0], 422)
        for who, picks in [(self.one, [0]), (self.two, [0, 1]), (self.two, [0, 1])]:
            self.assertEqual(self.request(path+vote, dict(picks=picks), who)[0], 200)
        update = self.request(path+"?after={0}&from={0}".format(mid), session=self.one)[1]["counts"][0]["poll"]
        self.assertEqual(update["participants"], 2)
        self.assertEqual(update["mine"], [0])
        self.assertEqual(update["choices"], [{"label": label, "count": n}
                                             for label, n in zip(poll["choices"], (2, 1, 0))])
        changed = self.request(path+vote, dict(picks=[2]), self.two)[1]
        self.assertEqual([c["count"] for c in changed["choices"]], [1, 0, 1])
        self.assertEqual(self.request(path+vote, dict(picks=[]), self.two)[1]["participants"], 1)
        private = self.request(self.root+"/channels", dict(name="비공개 투표"), self.one)[1]["id"]
        other = self.root+"/conversations/%s/board" % private
        self.assertEqual(self.request(other+vote, dict(picks=[0]), self.one)[0], 404)
        private_mid = self.request(other, post, self.one)[1]["id"]
        self.assertEqual(self.request(other+"/%s/vote" % private_mid, dict(picks=[1]), self.two)[0], 404)
        self.assertEqual(self.request(self.room+"/board", post, self.two)[0], 404)
        close = path+"/%s/close-poll" % mid
        self.assertEqual(self.request(close, {}, self.two)[0], 403)
        self.assertTrue(self.request(close, {}, self.one)[1]["closed"])
        self.assertEqual(self.request(path+vote, dict(picks=[]), self.one)[0], 409)
        self.halt()
        self.start_server()
        result = self.request(path, session=self.two)[1]["items"][0]["poll"]
        self.assertTrue(result["closed"])
        self.assertEqual(result["participants"], 1)
        self.assertEqual(result["mine"], [])

    def test_named_single_poll_deadline(self):
        path = self.channel_path+"/board"
        poll = dict(choices=["A", "B"], multiple=False, anonymous=False, ends_at=int(time.time()*1000)+60000)
        post = dict(title="회의", body="요일", key="day", poll=poll)
        for patch in [dict(choices=["A"]), dict(choices=["A", " a "]), dict(ends_at=1), dict(anonymous=1)]:
            self.assertEqual(self.request(path, dict(post, poll=dict(poll, **patch)), self.one)[0], 422)
        self.assertEqual(self.request(path, session=self.one)[1]["items"], [])
        mid = self.request(path, post, self.one)[1]["id"]
        vote = path+"/%s/vote" % mid
        self.assertEqual(self.request(vote, dict(picks=[0, 1]), self.two)[0], 422)
        self.assertEqual(self.request(vote, dict(picks=[1]), self.two)[1]["choices"][1]["voters"], ["An"])
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE board_polls SET ends_at=1 WHERE post_id=?", (mid,))
            db.commit()
        self.assertEqual(self.request(vote, dict(picks=[0]), self.two)[0], 409)
        result = self.request(path, session=self.one)[1]["items"][0]["poll"]
        self.assertTrue(result["closed"])
        self.assertEqual(result["choices"][1]["count"], 1)

    def test_channel_board_files_comments_and_permissions(self):
        data = dict(title="시안", body="검토 요청", key="board")
        path = self.channel_path + "/board"
        self.assertEqual(self.request(self.room + "/board", data, self.one)[0], 404)
        self.assertEqual(self.request(path, dict(data, title="  "), self.one)[0], 422)
        meta = json.dumps(dict(data, files=[dict(name="시안.txt", size=3), dict(name="빈.txt", size=0)])).encode()
        headers = {"X-Board-Metadata-Length": str(len(meta))}
        upload = path + "-files"
        self.assertEqual(self.binary(upload, self.one, meta+b"ab", **headers)[0], 422)
        self.assertEqual(self.request(path, session=self.two)[1]["items"], [])
        for expected in (201, 200):
            self.assertEqual(self.binary(upload, self.one, meta+b"abc", **headers)[0], expected)
        self.assertEqual(self.binary(upload, self.one, meta+b"xyz", **headers)[0], 409)
        self.assertEqual(self.request(path, data, self.one)[0], 409)
        post, = self.request(path, session=self.two)[1]["items"]
        self.assertEqual([f["size"] for f in post["files"]], [3, 0])
        file_path = "-files/" + str(post["files"][0]["id"])
        self.assertEqual(self.binary(path+file_path, self.two)[:2], (200, b"abc"))
        thread = "/" + str(post["id"]) + "/comments"
        reply = dict(body="확인했습니다", key="comment")
        for expected in (201, 200):
            self.assertEqual(self.request(path+thread, reply, self.two)[0], expected)
        self.assertEqual(self.request(path+thread, dict(reply, body="다른 댓글"), self.two)[0], 409)
        self.assertEqual(self.request(path, dict(data, key="second"), self.one)[0], 201)
        update = self.request(path+"?after={0}&from={0}".format(post["id"]), session=self.two)[1]
        self.assertEqual(len(update["items"]), 1)
        self.assertEqual(update["counts"], [dict(id=post["id"], comments=1)])
        private = self.request(self.root+"/channels", dict(name="비공개"), self.one)[1]["id"]
        other = self.root + "/conversations/" + str(private) + "/board"
        self.assertEqual(self.request(other, data, self.one)[0], 201)
        self.assertEqual(self.request(other, session=self.two)[0], 404)
        self.assertEqual(self.binary(other+"-files", self.two, meta+b"abc", **headers)[0], 404)
        self.assertEqual(self.binary(other+file_path, self.one)[0], 404)
        self.assertEqual(self.request(other+thread, reply, self.one)[0], 404)
        self.halt()
        self.start_server()
        comment, = self.request(path+thread, session=self.one)[1]["items"]
        self.assertEqual(comment["body"], reply["body"])
        self.assertEqual(self.binary(path+file_path, self.two)[:2], (200, b"abc"))

    def test_all_mentions_follow_room_access_and_deduplicate(self):
        three = self.login("Jo")
        with closing(sqlite3.connect(self.db)) as db:
            db.executemany("INSERT INTO employee_profiles(user_id,department,phone,email,job) VALUES(?,'구매팀','','','')",
                           [(1,), (2,), (3,)])
            db.commit()
        for room, key in [(self.room, "dm"), (self.channel_path, "channel")]:
            message = {"body": "@all @An @all 자료 확인", "client_message_id": key}
            self.assertEqual(self.request(room + "/messages", message, self.one)[0], 201)
            self.assertEqual(len(self.request(self.root + "/mentions", session=three)[1]["items"]),
                             int(key == "channel"))
        self.assertEqual(len(self.request(self.root + "/mentions", session=self.two)[1]["items"]), 2)
        self.assertEqual(self.request(self.root + "/mentions", session=self.one)[1]["items"], [])

    def test_retired_team_tags_do_not_send_mentions(self):
        three = self.login("Jo")
        with closing(sqlite3.connect(self.db)) as db:
            db.executemany("INSERT INTO employee_profiles(user_id,department,job,phone,email) VALUES(?,?,?,'','')",
                           [(1, "대표이사", ""), (2, "대표이사 / 실장 / 구매팀", ""), (3, "구매팀", "실장")])
            db.commit()
        message = {"body": "@[구매팀] @[실장] @[대표이사] 확인", "client_message_id": "team"}
        self.assertEqual(self.request(self.channel_path + "/messages", message, self.one)[0], 201)
        self.assertEqual(len(self.request(self.root + "/mentions", session=self.two)[1]["items"]), 0)
        self.assertEqual(self.request(self.root + "/mentions", session=three)[1]["items"], [])

    def test_personal_tasks_survive_restart_and_notify_once(self):
        endpoint = self.root + "/tasks"
        feed = self.root + "/notifications"
        now = int(time.time()*1000)
        data = dict(message_id=self.old_id, reply_id=0, title="Follow up", remind_at=now+60000, revision=None)
        self.assertEqual(self.request(endpoint, dict(data, remind_at=now-1), self.two)[0], 422)
        status, body, _ = self.request(endpoint, data, self.two)
        self.assertEqual(status, 200, body)
        task = body["items"][0]
        self.assertEqual(self.request(endpoint, data, self.two)[0], 409)
        self.assertEqual(self.request(endpoint, session=self.one)[1]["items"], [])
        revision = dict(revision=task["revision"])
        self.assertEqual(self.request(endpoint+"/remove", revision, self.one)[0], 404)
        self.assertEqual(self.request(endpoint+"/notify", {}, self.two)[1], {})
        self.halt()
        self.start_server()
        self.assertEqual(self.request(endpoint, session=self.two)[1]["items"], [task])
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE message_tasks SET remind_at=?", (now-1,))
            db.commit()
        self.assertEqual(self.request(feed, session=self.one)[1]["tasks"], dict(overdue=0, pending=False))
        self.assertEqual(self.request(feed, session=self.two)[1]["tasks"], dict(overdue=1, pending=True))
        for mode in ("off", "all"):
            self.request(self.root+"/notification-preferences", dict(mode=mode, quiet_until=0, sound=False), self.two)
            result = self.request(endpoint+"/notify", {}, self.two)[1]
            if mode == "off":
                self.assertEqual(result, {})
            else:
                self.assertEqual(result["task"]["title"], data["title"])
        self.assertEqual(self.request(endpoint+"/notify", {}, self.two)[1], {})
        self.assertFalse(self.request(feed+"?after=0", session=self.two)[1]["tasks"]["pending"])
        updated = self.request(endpoint, dict(data, **revision), self.two)[1]["items"][0]
        self.assertNotEqual(task["revision"], updated["revision"])
        self.assertEqual(self.request(endpoint+"/toggle", revision, self.two)[0], 404)
        done = self.request(endpoint+"/toggle", dict(revision=updated["revision"]), self.two)[1]["items"][0]
        self.assertEqual(done["completed"], 1)
        self.assertEqual(self.request(feed, session=self.two)[1]["tasks"], dict(overdue=0, pending=False))
        reopened = self.request(endpoint+"/toggle", dict(revision=done["revision"]), self.two)[1]["items"][0]
        self.assertEqual(reopened["completed"], 0)
        self.assertEqual(self.request(endpoint+"/remove", dict(revision=reopened["revision"]), self.two)[1]["items"], [])

    def test_task_reply_and_message_visibility(self):
        endpoint = self.root + "/tasks"
        msg = self.room + "/messages/" + str(self.old_id)
        self.request(msg+"/reply", {"body":"reply", "key":"task-reply"}, self.one)
        reply = self.request(msg+"/thread", session=self.two)[1]["replies"][0]["id"]
        data = dict(message_id=self.old_id, reply_id=reply, title="Private", remind_at=None, revision=None)
        self.assertEqual(self.request(endpoint, data, self.login("Jo"))[0], 404)
        self.assertEqual(self.request(endpoint, dict(data, reply_id=reply+999), self.two)[0], 404)
        self.assertEqual(self.request(endpoint, data, self.two)[0], 200)
        self.assertEqual(self.request(endpoint, dict(data, reply_id=0), self.two)[0], 200)
        self.assertEqual(len(self.request(endpoint, session=self.two)[1]["items"]), 2)
        self.assertEqual(self.request(msg+"/hide", {}, self.two)[0], 200)
        self.assertEqual(self.request(endpoint, session=self.two)[1]["items"], [])
        self.assertEqual(self.request(endpoint, data, self.two)[0], 404)

    def test_message_task_cannot_notify_after_private_channel_removal(self):
        channel = self.request(self.root+"/channels", {"name":"private"}, self.one)[1]["id"]
        room = self.root+"/channels/%d" % channel
        invitation = self.request(room+"/invitations", {"invitee_id":2}, self.one)[1]["id"]
        self.assertEqual(self.binary(self.root+"/invitations/%d/accept" % invitation, self.two, b"",
                                     **{"Content-Type":"application/json"})[0], 200)
        path = self.root+"/conversations/%d/messages" % channel
        mid = self.request(path, {"client_message_id":"task", "body":"test"}, self.one)[1]["id"]
        endpoint = self.root+"/tasks"
        data = dict(message_id=mid, reply_id=0, title="Private reminder", remind_at=None, revision=None)
        status, page, _ = self.request(endpoint, data, self.two)
        self.assertEqual(status, 200)
        revision = page["items"][0]["revision"]
        self.assertEqual(self.request(room+"/remove-member", {"member_id":2}, self.one)[0], 200)
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE message_tasks SET remind_at=1")
            db.commit()
        self.assertEqual(self.request(endpoint, session=self.two)[1]["items"], [])
        self.assertEqual(self.request(endpoint+"/notify", {}, self.two)[1], {})
        self.assertEqual(self.request(endpoint+"/toggle", dict(revision=revision), self.two)[0], 404)

    def test_local_translation_preferences_and_failure_stay_local(self):
        self.halt()
        self.start_server(CHAT_TRANSLATION_GGUF=str(self.db.parent / "missing.gguf"))
        prefs = self.root + "/ai/preferences"
        default = self.request(prefs, session=self.two)[1]
        self.assertTrue(default["local_translation"] and default["auto_translate"])
        self.assertTrue(default["local_summary"])
        # No model file is present and the cloud mock changes every translation.
        # Matching messages and replies must bypass both.
        original = "민수가 금요일 15시까지 시안을 공유할게요"
        mid = self.request(self.room + "/messages", {"body":original,"client_message_id":"same-ko"}, self.one)[1]["id"]
        root = self.room + "/messages/" + str(mid)
        self.assertEqual(self.request(root+"/reply", {"body":"확인했습니다.","key":"same-ko-reply"}, self.one)[0], 201)
        reply = self.request(root+"/thread", session=self.two)[1]["replies"][0]
        batch = [{"kind":"message","id":mid},{"kind":"reply","id":reply["id"]}]
        status, same, _ = self.request(self.room + "/ai/translations", {"items":batch}, self.two)
        self.assertEqual(status, 200)
        self.assertEqual([item["text"] for item in same["items"]], [original,"확인했습니다."])
        with closing(sqlite3.connect(self.db)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM ai_cache").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT count(*) FROM ai_usage").fetchone()[0], 0)
        self.request(prefs, {"language": "en", "auto_translate": True}, self.two)
        self.request(prefs, {"language": "ko", "auto_translate": False}, self.one)
        self.assertFalse(self.request(prefs, session=self.one)[1]["auto_translate"])
        for room, key in ((self.room, "late-dm"), (self.channel_path, "late-channel")):
            message = self.request(room + "/messages", {"body": "민 지각~~", "client_message_id": key}, self.one)[1]
            data = {"items": [{"kind": "message", "id": message["id"]}]}
            status, result, _ = self.request(room + "/ai/translations", data, self.two)
            self.assertEqual(status, 200)
            item = result["items"][0]
            self.assertEqual((item["body"], item["text"]), ("민 지각~~", "민 is late~~"))
        # The cloud mock would return 200 if a local worker failure triggered a fallback.
        status, _, _ = self.request(self.room + "/ai/translations",
                                    {"items": [{"kind": "message", "id": self.old_id}]}, self.two)
        self.assertEqual(status, 503)

    def test_join_search_locale_and_restart(self):
        status, _, _ = self.request("/join", {"name": "Léa", "password": self.password, "invite": "test-invite"})
        self.assertEqual(status, 200)
        fresh = self.login("Léa")
        self.assertEqual(self.request("/session", session=fresh)[1]["me"], "Léa")
        self.assertEqual(self.request(self.root + "/ai/preferences", {"language": "fr", "auto_translate": True}, fresh)[0], 200)
        answer = self.request(self.root + "/ai/search", {"messages": [{"role": "user", "content": "test question"}]}, fresh)
        self.assertEqual((answer[0], answer[1]["language"], answer[1]["citations"][0]["url"]), (200, "fr", "https://example.org/"))
        self.halt()
        self.start_server()
        self.assertEqual(self.request("/session", session=fresh)[0], 200)
        self.assertEqual(self.request(self.room + "/messages", session=self.two)[1]["items"][0]["id"], self.old_id)
        self.assertIn(b'"language":"fr"', self.binary("/ui-language-data.js", fresh)[1])
        self.assertEqual(self.request("/logout", {}, fresh)[0], 200)
        self.assertEqual(self.request("/session", session=fresh)[0], 401)

    def test_existing_session_and_verified_backups(self):
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("INSERT INTO sessions VALUES(?,?,?,?)", ("pre-migration-session",1,"fixture",int(time.time())+3600))
            db.commit()
        self.halt()
        self.start_server()
        self.assertEqual(self.request("/session",session=("chat=pre-migration-session","fixture"))[1]["id"],1)
        directory = self.db.parent / "backups"
        root = Path(__file__).resolve().parents[1]
        script = ("import {initialize,backupDatabase} from './node_runtime.mjs'; initialize();"
                  "for(let i=0;i<3;i++) await backupDatabase(process.argv[1],2);")
        subprocess.run([shutil.which("node"),"--input-type=module","-e",script,str(directory)], cwd=root,
                       env=dict(os.environ,CHAT_DB=str(self.db)), check=True, capture_output=True)
        files = list(directory.glob("*.sqlite3"))
        self.assertEqual(len(files),2)
        with closing(sqlite3.connect(self.db)) as db:
            current = list(db.iterdump())
        for item in files:
            with closing(sqlite3.connect(item)) as copy:
                self.assertEqual(copy.execute("PRAGMA quick_check").fetchone()[0],"ok")
                self.assertTrue(list(copy.iterdump())==current,"Backup contents differ")

    def test_fresh_database_bootstrap(self):
        self.halt()
        self.db = self.db.with_name("new.sqlite3")
        self.start_server()
        self.assertEqual(self.request("/join",{"name":"QA","password":self.password,"invite":"test-invite"})[0],200)
        actor = self.login("QA")
        channels = self.request(self.root+"/conversations",session=actor)[1]["items"]
        self.assertEqual({r["name"] for r in channels},{"팀-라운지","공지사항","프로젝트","디자인"})

    def test_workspace_reads_and_writes_match_legacy(self):
        for route, data, session in [
            ("/my-profile/details", dict(display_name="An", department="구매팀", job="매니저", email="", phone="", portrait=""), self.two),
            ("/presence", dict(client_id="standalone-client-test", conversation_id=self.cid, active=True, typing=True), self.two),
            ("/notes", dict(recipients=[2], key="note", body="test note"), self.one),
            ("/notification-preferences", dict(mode="all", quiet_until=0, sound=True), self.two),
            ("/conversations/%d/notifications" % self.cid, dict(mode="mentions"), self.two),
            ("/channels/%d/my-name" % self.channel, dict(name="alias"), self.two),
            ("/conversations/%d/messages/%d/saved" % (self.cid,self.old_id), dict(enabled=True), self.two),
            ("/conversations/%d/messages/%d/pins" % (self.cid,self.old_id), dict(enabled=True), self.two),
        ]:
            with self.subTest(write=route):
                self.assertIn(self.request(self.root + route, data, session)[0], (200,201))
        paths = ["directory","my-profile/details","conversations","invitations","notes/inbox","notes/sent",
                 "mentions","unread-threads","notifications?after=0","notification-preferences","saved",
                 "search?q="+quote("이전"),"conversations/%d/members/1" % self.cid]
        paths += ["conversations/%d/%s" % (self.cid, item) for item in ("live","members","pins","thread-counts")]
        for route in paths:
            with self.subTest(read=route):
                endpoint = self.root + "/" + route
                expected = api.route_get(self.db, endpoint, api.Session(2,"test"))
                actual = self.request(endpoint, session=self.two)
                self.assertEqual(actual[:2], (expected[0],json.loads(json.dumps(expected[1]))))
        note = self.request(self.root + "/notes/inbox", session=self.two)[1]["items"][0]["id"]
        self.assertEqual(self.request(self.root + "/notes/%d/read" % note, {}, self.two)[1]["unread_notes"], 0)
        channel = self.request(self.root+"/channels", {"name":"private"},self.one)[1]["id"]
        room = self.root+"/channels/%d" % channel
        invitation = self.request(room+"/invitations", {"invitee_id":2},self.one)[1]["id"]
        status, _, _ = self.binary(self.root+"/invitations/%d/accept" % invitation, self.two, b"", **{"Content-Type":"application/json"})
        self.assertEqual(status,200)
        self.assertEqual(self.request(room+"/remove-member", {"member_id":2},self.one)[0],200)
        self.assertEqual(self.request(self.root+"/conversations/%d/members" % channel,session=self.two)[0],404)
