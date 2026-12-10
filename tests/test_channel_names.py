import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import messenger_api as api
import server


class PersonalChannelNamesTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Path(self.temp.name) / "test.sqlite3"
        self.db_patch = patch.object(server, "DB", self.db)
        self.db_patch.start()
        self.addCleanup(self.db_patch.stop)
        server.initialize()
        with api.write(self.db) as conn:
            for uid in (1, 2, 3, 4):
                conn.execute("INSERT INTO users VALUES(?,?,?,?)", (uid, f"user{uid}", f"사용자{uid}", "test"))
                conn.execute("INSERT INTO workspace_members VALUES(1,?,?)", (uid, "inactive" if uid == 4 else "active"))
            conn.execute("INSERT INTO workspaces VALUES(2,'다른 팀')")
            conn.execute("INSERT INTO workspace_members VALUES(2,1,'active')")
        self.private = api.create_channel(self.db, 1, 1, "팀-라운지", "private")["id"]
        self.public = api.create_channel(self.db, 1, 1, "공지사항", "public")["id"]
        _, invitation = api.invite_member(self.db, 1, self.private, 1, 2)
        api.accept_invitation(self.db, 1, invitation["id"], 2)

    def rename(self, uid, cid, name, *, wid=1, csrf="test-csrf", extra=None):
        body = {"name": name, **(extra or {})}
        return api.route_post(self.db, f"/api/workspaces/{wid}/channels/{cid}/my-name",
                              api.Session(uid, "test-csrf"), csrf, json.dumps(body).encode())

    def channel(self, uid, cid):
        return next(item for item in api.list_conversations(self.db, 1, uid)["items"] if item["id"] == cid)

    def test_regular_member_names_are_private_and_independent(self):
        self.assertEqual(self.channel(2, self.private)["my_role"], "member")
        self.assertEqual(self.rename(2, self.private, "  나의 작업방  ")[0], 200)
        self.assertEqual(self.channel(2, self.private)["name"], "나의 작업방")
        self.assertEqual(self.channel(1, self.private)["name"], "팀-라운지")
        self.assertEqual(self.rename(1, self.private, "내 라운지")[0], 200)
        server.initialize()  # A restart must preserve each user's saved name.
        self.assertEqual(self.channel(1, self.private)["name"], "내 라운지")
        self.assertEqual(self.channel(2, self.private)["name"], "나의 작업방")
        self.assertEqual(self.channel(2, self.private)["original_name"], "팀-라운지")

    def test_reset_only_changes_the_current_users_name(self):
        self.rename(1, self.public, "관리자 공지")
        self.rename(2, self.public, "내 공지")
        self.assertEqual(self.rename(2, self.public, "   ")[0], 200)
        self.assertEqual(self.channel(2, self.public)["name"], "공지사항")
        self.assertEqual(self.channel(2, self.public)["personal_name"], "")
        self.assertEqual(self.channel(1, self.public)["name"], "관리자 공지")
        self.rename(2, self.public, "새 이름")
        self.rename(2, self.public, "공지사항")
        self.assertEqual(self.channel(2, self.public)["personal_name"], "")

    def test_no_access_inactive_wrong_workspace_and_direct_messages_are_rejected(self):
        _, dm = api.open_dm(self.db, 1, 1, 2)
        for uid, cid, wid in ((3, self.private, 1), (4, self.public, 1), (1, self.private, 2), (1, dm["id"], 1)):
            with self.subTest(uid=uid, cid=cid, wid=wid):
                self.assertEqual(self.rename(uid, cid, "변경 시도", wid=wid)[0], 404)
        self.rename(2, self.private, "내 이름")
        api.remove_member(self.db, 1, self.private, 1, 2)
        self.assertEqual(self.rename(2, self.private, "다시 변경")[0], 404)
        self.assertNotIn(self.private, [r["id"] for r in api.list_conversations(self.db, 1, 2)["items"]])

    def test_authentication_csrf_and_user_id_spoofing_are_rejected(self):
        path = f"/api/workspaces/1/channels/{self.public}/my-name"
        self.assertEqual(api.route_post(self.db, path, None, "", b'{"name":"x"}')[0], 401)
        self.assertEqual(self.rename(2, self.public, "x", csrf="wrong")[0], 403)
        self.assertEqual(self.rename(2, self.public, "x", extra={"user_id": 1})[0], 422)
        self.assertEqual(self.channel(1, self.public)["name"], "공지사항")

    def test_invalid_names_leave_the_saved_name_unchanged(self):
        self.rename(2, self.public, "내 공지")
        for value in (None, 123, [], {}, "가" * 81, "여러\n줄", "탭\t문자"):
            with self.subTest(value=value):
                self.assertEqual(self.rename(2, self.public, value)[0], 422)
                self.assertEqual(self.channel(2, self.public)["name"], "내 공지")
        self.assertEqual(self.rename(2, self.public, "가" * 80)[0], 200)

    def test_search_saved_and_pinned_messages_use_the_viewers_name(self):
        _, message = api.send_message(self.db, 1, self.private, 1, "message-key", "검색할 메시지")
        self.rename(2, self.private, "내 검색방")
        api.change_mark(self.db, 1, self.private, message["id"], 2, "saved", True)
        api.change_mark(self.db, 1, self.private, message["id"], 1, "pins", True)
        self.assertEqual(api.search_messages(self.db, 1, 2, "q=검색")["items"][0]["conversation_name"], "내 검색방")
        self.assertEqual(api.search_messages(self.db, 1, 1, "q=검색")["items"][0]["conversation_name"], "팀-라운지")
        self.assertEqual(api.marked_messages(self.db, 1, 2)["items"][0]["conversation_name"], "내 검색방")
        self.assertEqual(api.marked_messages(self.db, 1, 2, self.private)["items"][0]["conversation_name"], "내 검색방")
        self.assertEqual(api.marked_messages(self.db, 1, 1, self.private)["items"][0]["conversation_name"], "팀-라운지")

    def test_existing_database_upgrade_preserves_channels_and_messages(self):
        _, message = api.send_message(self.db, 1, self.private, 1, "existing-key", "기존 대화")
        with api.write(self.db) as conn:
            conn.execute("DROP TABLE channel_aliases")
        server.initialize()
        server.initialize()
        self.assertEqual(self.rename(2, self.private, "새 표시 이름")[0], 200)
        self.assertEqual(self.channel(1, self.private)["name"], "팀-라운지")
        self.assertEqual(api.list_messages(self.db, 1, self.private, 2, limit=50)["items"][0]["id"], message["id"])


if __name__ == "__main__":
    unittest.main()
