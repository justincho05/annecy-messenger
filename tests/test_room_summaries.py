import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import messenger_api as api
import room_summaries as summaries
import server


class RoomSummaryTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.db = Path(folder.name)/"test.sqlite3"
        with patch.object(server, "DB", self.db):
            server.initialize()
        with api.write(self.db) as conn:
            for uid in (1,2,3):
                conn.execute("INSERT INTO users VALUES(?,?,?,?)",(uid,str(uid),str(uid),"test"))
                conn.execute("INSERT INTO workspace_members VALUES(1,?,'active')",(uid,))
        self.channel = api.create_channel(self.db,1,1,"디자인","private")["id"]
        _, invitation = api.invite_member(self.db,1,self.channel,1,2)
        api.accept_invitation(self.db,1,invitation["id"],2)
        self.dm = api.open_dm(self.db,1,1,2)[1]["id"]

    def request(self,cid,uid,path,data=None):
        session=api.Session(uid,"csrf")
        url=f"/api/workspaces/1/conversations/{cid}/"+path
        if data is None: return api.route_get(self.db,url,session)
        return api.route_post(self.db,url,session,"csrf",json.dumps(data).encode())

    def test_review_save_visibility_and_deletion(self):
        for room,mode in ((self.channel,"today"),(self.dm,"dates")):
            with self.subTest(room=room):
                _,msg=api.send_message(self.db,1,room,2,"test-key","승인")
                key="m"+str(msg["id"])
                today=datetime.now(summaries.KST).date().isoformat()
                with patch.object(summaries,"generate",return_value=("제목",[dict(group="결정 사항",text="승인",refs=[key])])) as model:
                    payload=dict(mode=mode,start=today,end=today,keys=[])
                    self.assertEqual(self.request(room,3,"summary-draft",payload)[0],404)
                    status,draft=self.request(room,1,"summary-draft",payload)
                    self.assertEqual(status,200,draft)
                    self.assertEqual([r["key"] for r in model.call_args.args[0]],[key])
                self.assertEqual(self.request(room,2,"summaries")[1]["items"],[])
                save=dict(id=draft["id"],title="편집",texts=["확정"])
                self.assertEqual(self.request(room,2,"summaries",save)[0],404)
                self.assertEqual(self.request(room,1,"summaries",save)[0],200)
                self.assertEqual(self.request(room,1,"summaries",save)[0],200)
                saved,=self.request(room,2,"summaries")[1]["items"]
                self.assertEqual((saved["title"],saved["items"][0]["text"]),("편집","확정"))
                self.assertEqual(self.request(room,3,"summaries")[0],404)
                api.modify_content(self.db,1,room,msg["id"],2,"messages","delete",{})
                self.assertEqual(self.request(room,1,"summaries")[1]["items"],[])

    def test_unread_snapshot_retains_reply_and_context_after_read(self):
        _,parent=api.send_message(self.db,1,self.dm,1,"a","근거")
        with api.write(self.db) as conn:
            rid=conn.execute("INSERT INTO thread_replies(parent_id,author_id,request_key,body) VALUES(?,2,'a','답장')",(parent["id"],)).lastrowid
        keys=self.request(self.dm,1,"summary-unread")[1]["keys"]
        self.assertEqual(keys,["r"+str(rid)])
        with api.write(self.db) as conn:
            conn.execute("INSERT INTO thread_reads VALUES(1,?,?)",(parent["id"],rid))
        self.assertEqual(self.request(self.dm,1,"summary-unread")[1]["keys"],[])
        api.send_message(self.db,1,self.dm,2,"later","입장 후 메시지")
        with patch.object(summaries,"generate",return_value=("제목",[dict(group="주요 내용",text="답장",refs=keys)])) as model:
            status,result=self.request(self.dm,1,"summary-draft",dict(mode="unread",keys=keys,start="",end=""))
            self.assertEqual(status,200,result)
            self.assertEqual([(r["body"],r["context"]) for r in model.call_args.args[0]],[("답장",False),("근거",True)])
