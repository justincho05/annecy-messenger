import hashlib
import json
import os
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

import messenger_api as api
import messenger_ai as ai
from test_node_dm import NodeChatFixture


class NodeChannelsTest(NodeChatFixture):
    def setUp(self):
        mock = Path(__file__).with_name("node_mock_provider.mjs").resolve().as_uri()
        env = patch.dict(os.environ, {"NODE_OPTIONS": "--import=" + mock, "OPENAI_API_KEY": "test-fixture",
                         "CHAT_AI_ENABLED": "1", "CHAT_AI_DAILY_REQUEST_LIMIT": "500"})
        env.start()
        self.addCleanup(env.stop)
        super().setUp()
        self.one, self.two = self.login("민"), self.login("An")
        self.channel_path = self.root + "/conversations/" + str(self.channel)

    def binary(self, path, session, body=None, **headers):
        headers.update({"Cookie":session[0], "X-CSRF-Token":session[1]})
        with closing(HTTPConnection("127.0.0.1", self.http.server_port, timeout=10)) as conn:
            conn.request("GET" if body is None else "POST",path,body,headers)
            response = conn.getresponse()
            return response.status,response.read(),dict(response.getheaders())

    def test_channel_files_old_new_album_range_and_notes(self):
        status, private, _ = self.request(self.root+"/channels", {"name":"비공개","visibility":"private"}, self.one)
        self.assertEqual(status,201)
        path = self.root+"/conversations/"+str(private["id"])
        self.assertEqual(self.request(path+"/messages",session=self.two)[0],404)
        public = self.channel_path
        msg = self.request(public+"/messages", {"body":"@An 채널","client_message_id":"channel-post"}, self.one)
        self.assertEqual(msg[0],201)
        self.assertEqual(self.request(public+"/read",{"message_id":msg[1]["id"]},self.two)[0],200)
        self.assertEqual(self.request(public+"/messages",session=self.two)[1]["items"][-1]["body"],"@An 채널")
        old_id = api.send_message(self.db,1,self.channel,1,"legacy-file","이전.txt")[1]["id"]
        with api.write(self.db) as db:
            db.execute("INSERT INTO attachments VALUES(?,?,?,?,?,?)",
                       (old_id,"이전.txt","application/octet-stream",3,hashlib.sha256(b"old").hexdigest(),b"old"))
        self.assertEqual(self.binary(public+"/files/"+str(old_id),self.two)[1],b"old")
        content = bytes(range(256))*1600
        headers = {"X-Filename":quote("거래처.txt"),"X-File-Key":"binary-test"}
        upload = self.binary(path+"/files",self.one,content,**headers)
        self.assertEqual(upload[0],201)
        link = path+"/files/"+str(json.loads(upload[1])["id"])
        self.assertEqual(self.binary(path+"/files",self.one,content,**headers)[0],200)
        self.assertEqual(self.binary(path+"/files",self.one,b"other",**headers)[0],409)
        self.assertEqual(self.binary(link,self.two)[0],404)
        self.assertEqual(self.binary(link,self.one)[1],content)
        part = self.binary(link,self.one,Range="bytes=4-16")
        self.assertEqual((part[0],part[1],part[2]["Content-Range"]),(206,content[4:17],"bytes 4-16/"+str(len(content))))
        self.assertEqual(self.binary(link,self.one,Range="bytes=999999-")[0],416)
        meta = json.dumps([["사진.png",8],["빈.txt",0]]).encode()
        album = meta+bytes.fromhex("89504e470d0a1a0a")
        header = {"X-Album-Metadata-Length":str(len(meta)),"X-File-Key":"bundle-"+"1"*32}
        status, response, _ = self.binary(public+"/files",self.one,album,**header)
        self.assertEqual(status,201)
        mid = json.loads(response)["id"]
        self.assertEqual(self.binary(public+"/files",self.one,album,**header)[0],200)
        self.assertEqual(self.binary(public+"/files/"+str(mid)+"/1",self.two)[:2],(200,b""))
        media = self.request(public+"/media?type=image",session=self.two)[1]["items"]
        self.assertEqual(self.binary(media[0]["url"],self.two)[1],album[len(meta):])
        note_meta = json.dumps({"key":"note","recipients":[2],"body":"","files":[{"name":"a.txt","size":3}]}).encode()
        notes = self.root+"/notes-with-files"
        note = self.binary(notes,self.one,note_meta+b"abc",**{"X-Note-Metadata-Length":str(len(note_meta))})
        self.assertEqual(note[0],201)
        self.assertEqual(self.binary(notes,self.one,note_meta+b"abc",**{"X-Note-Metadata-Length":str(len(note_meta))})[0],200)
        with api.transaction(self.db,writing=False) as db:
            fid = db.execute("SELECT id FROM note_files WHERE note_id=?",(json.loads(note[1])["id"],)).fetchone()[0]
        self.assertEqual(self.binary(self.root+"/note-files/"+str(fid),self.two)[1],b"abc")
        self.assertEqual(self.binary(self.root+"/note-files/"+str(fid),self.login("Jo"))[0],404)

    def test_cached_translation_summaries_replies_and_permissions(self):
        pref = self.request(self.root+"/ai/preferences",{"language":"vi","auto_translate":True},self.two)
        self.assertTrue(pref[1]["available"])
        mid = self.old_id
        translate = self.room+"/ai/translations"
        data = {"items":[{"kind":"message","id":mid}]}
        status,result,_ = self.request(translate,data,self.two)
        self.assertEqual(status,200)
        self.assertEqual((result["language"],result["items"][0]["body"],result["items"][0]["text"]),
                         ("vi","이전 대화","Translated 이전 대화"))
        with patch.object(ai,"generate",side_effect=AssertionError("Expected existing cache")):
            self.assertEqual(ai.translations(self.db,1,self.cid,2,json.dumps(data).encode()),result)
        snap = self.request(self.room+"/messages?after_id=0",session=self.two)[1]["unread_snapshot"]["token"]
        self.request(self.room+"/read",{"message_id":mid},self.two)
        unread = self.request(self.room+"/ai/unread-summary",{"snapshot":snap},self.two)
        self.assertEqual(unread[0],200,unread[1].get("error",{}).get("code"))
        self.assertEqual((unread[0],unread[1]["sections"]["highlights"][0]["message_ids"]),(200,[mid]))
        self.assertEqual(self.request(self.room+"/ai/unread-summary",{"snapshot":snap},self.one)[0],409)
        self.assertEqual(self.request(translate,data,self.login("Jo"))[0],404)
        self.request(self.room+"/messages/"+str(mid)+"/reply",{"body":"기존 답장","key":"reply"},self.one)
        args = {"start":"2020-01-01T00:00:00Z","end":"2090-01-01T00:00:00Z","snapshot":None}
        period = self.request(self.room+"/ai/period-summary",args,self.two)
        self.assertEqual((period[0],period[1]["count"]),(200,2))
        self.assertEqual({s["kind"] for s in period[1]["sources"]},{"message","reply"})
        self.assertTrue(any(i<0 for i in period[1]["sections"]["highlights"][0]["message_ids"]))
        with api.write(self.db) as db:
            db.execute("INSERT INTO hidden_content VALUES(2,'messages',?)",(mid,))
        self.assertEqual(self.request(translate,data,self.two)[1]["items"],[])
        self.assertEqual(self.request(self.room+"/ai/period-summary",args,self.two)[1]["count"],0)

    def test_channel_reply_edit_and_reactions_match_python(self):
        path = self.channel_path
        mid = self.request(path+"/messages",{"body":"첫 메시지","client_message_id":"thread"},self.one)[1]["id"]
        root = path+"/messages/"+str(mid)
        self.assertEqual(self.request(root+"/reply",{"body":"@민 확인","key":"reply"},self.two)[0],201)
        rid = self.request(root+"/thread",session=self.one)[1]["replies"][0]["id"]
        reply = path+"/replies/"+str(rid)
        self.assertEqual(self.request(root+"/thread-read",{"reply_id":rid},self.one)[0],200)
        for url in (root,reply):
            self.assertEqual(self.request(url+"/reaction",{"emoji":"👍","enabled":True},self.one)[0],200)
        self.assertEqual(self.request(reply+"/edit",{"body":"영업팀 확인"},self.one)[0],403)
        self.assertEqual(self.request(reply+"/edit",{"body":"영업팀 확인"},self.two)[0],200)
        self.assertEqual(self.request(root+"/edit",{"body":"수정 완료"},self.one)[0],200)
        self.assertEqual(self.request(root+"/thread",session=self.one)[1],api.thread(self.db,1,self.channel,mid,1)[1])
        self.assertEqual(self.request(reply+"/hide",{},self.one)[0],200)
        for uid,session in ((1,self.one),(2,self.two)):
            self.assertEqual(self.request(path+"/activity",session=session)[1],api.inline_activity(self.db,1,self.channel,uid))
        self.assertEqual(self.request(root+"/delete",{},self.one)[0],200)
        self.assertEqual(self.request(root+"/thread",session=self.two)[1],api.thread(self.db,1,self.channel,mid,2)[1])

    def test_period_continuation_and_existing_python_cache(self):
        with api.write(self.db) as db:
            for number in range(201):
                api.insert_message(db,1,self.channel,1,"page-"+str(number),"메시지 "+str(number))
        args = {"start":"2020-01-01T00:00:00Z","end":"2090-01-01T00:00:00Z","snapshot":None}
        path = self.channel_path+"/ai/period-summary"
        first = self.request(path,args,self.two)[1]
        self.assertEqual((first["count"],first["total"],first["partial"]),(200,201,True))
        with patch.object(ai,"generate",side_effect=AssertionError("Expected existing summary cache")):
            legacy = ai.summarize(self.db,1,self.channel,2,json.dumps(args).encode(),period=True)
        self.assertEqual((first["sections"],first["sources"]),(legacy["sections"],legacy["sources"]))
        api.send_message(self.db,1,self.channel,2,"later","범위 밖 메시지")
        last = self.request(path,{"start":None,"end":None,"snapshot":first["next_snapshot"]},self.two)[1]
        self.assertEqual((last["count"],last["partial"],last["next_snapshot"]),(1,False,None))

    def test_invalid_output_and_edit_during_generation(self):
        msg = self.request(self.channel_path+"/messages",{"client_message_id":"invalid","body":"bad-response"},self.one)[1]
        data = {"items":[{"kind":"message","id":msg["id"]}]}
        self.assertEqual(self.request(self.channel_path+"/ai/translations",data,self.two)[0],502)
        # The Korean source must require translation for this in-flight edit test.
        self.request(self.root+"/ai/preferences", {"language":"en","auto_translate":True}, self.two)
        def edit_source(*_):
            with api.write(self.db) as db:
                db.execute("INSERT INTO content_changes VALUES('messages',?,'수정됨')",(self.old_id,))
        with patch.object(ai,"reserve_request",side_effect=edit_source):
            self.assertEqual(self.request(self.room+"/ai/translations",{"items":[{"kind":"message","id":self.old_id}]},self.two)[0],409)
