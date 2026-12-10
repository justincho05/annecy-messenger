import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import messenger_api as api
import server


class WorkspaceAdminTest(unittest.TestCase):
    def test_member_admin_can_invite_without_seeing_other_conversations(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(server, "DB", Path(folder)/"db"):
            server.initialize()
            db = server.DB
            with api.write(db) as conn:
                for uid in range(1, 5):
                    conn.execute("INSERT INTO users VALUES(?,?,?,?)", (uid, str(uid), str(uid), "test"))
                    conn.execute("INSERT INTO workspace_members VALUES(1,?,'active')", (uid,))
                conn.execute("INSERT INTO workspace_admins VALUES(1,2)")
            cid = api.create_channel(db, 1, 1, "검토", "private")["id"]
            _, inv = api.invite_member(db, 1, cid, 1, 2)
            api.accept_invitation(db, 1, inv["id"], 2)
            _, inv = api.invite_member(db, 1, cid, 2, 3)
            api.accept_invitation(db, 1, inv["id"], 3)
            with self.assertRaises(api.ApiError):
                api.invite_member(db, 1, cid, 3, 4)
            api.remove_member(db, 1, cid, 2, 3)
            other = api.create_channel(db, 1, 1, "별도", "private")["id"]
            _, dm = api.open_dm(db, 1, 1, 4)
            visible = {c["id"] for c in api.list_conversations(db, 1, 2)["items"]}
            self.assertIn(cid, visible)
            self.assertNotIn(other, visible)
            self.assertNotIn(dm["id"], visible)
