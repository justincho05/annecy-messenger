import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from contextlib import closing
from unittest.mock import patch

import messenger_api as api
import server
from maintenance import app_version, backup_database


class MessengerFeaturesTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Path(self.temp.name)/"test.sqlite3"
        patcher = patch.object(server, "DB", self.db)
        patcher.start()
        self.addCleanup(patcher.stop)
        server.initialize()
        with api.write(self.db) as conn:
            for uid in (1,2,3):
                conn.execute("INSERT INTO users VALUES(?,?,?,?)", (uid,str(uid),f"사용자{uid}","test"))
                conn.execute("INSERT INTO workspace_members VALUES(1,?,'active')", (uid,))
            conn.execute("INSERT INTO workspace_admins VALUES(1,3)")
        self.room = api.create_channel(self.db,1,1,"팀","private")["id"]
        _,inv = api.invite_member(self.db,1,self.room,1,2)
        api.accept_invitation(self.db,1,inv["id"],2)

    def get(self, uid, path):
        return api.route_get(self.db,"/api/workspaces/1/"+path,api.Session(uid,"csrf"))

    def post(self, uid, path, data, csrf="csrf"):
        return api.route_post(self.db,"/api/workspaces/1/"+path,api.Session(uid,"csrf"),csrf,json.dumps(data).encode())

    def send(self, key, body="hello", uid=1, room=None):
        return api.send_message(self.db,1,room or self.room,uid,key,body)[1]["id"]

    def test_notifications_start_at_now_and_never_include_inaccessible_messages(self):
        first=self.send("old")
        status,initial=self.get(2,"notifications")
        self.assertEqual(status,200)
        self.assertEqual(initial["items"],[])
        self.assertEqual(initial["cursor"],first)
        public=api.create_channel(self.db,1,1,"전체","public")["id"]
        secret=api.create_channel(self.db,1,1,"비밀","private")["id"]
        self.send("secret","비공개",room=secret)
        visible=self.send("visible",room=public)
        self.send("self",uid=2)
        _,page=self.get(2,f"notifications?after={first}")
        self.assertEqual([r["id"] for r in page["items"]],[visible])
        self.assertGreater(page["cursor"],visible)
        self.assertEqual(self.get(2,f"notifications?after={page['cursor']}")[1]["items"],[])

    def test_notification_preferences_channel_mute_mentions_and_quiet_time(self):
        settings={"mode":"mentions","sound":True,"quiet_until":0}
        self.assertEqual(self.post(2,"notification-preferences",settings)[0],200)
        self.send("plain")
        mentioned=self.send("mention","@사용자2 확인 부탁해요")
        _,page=self.get(2,"notifications?after=0")
        self.assertEqual([r["id"] for r in page["items"]],[mentioned])
        self.post(2,f"conversations/{self.room}/notifications",{"mode":"off"})
        self.assertEqual(self.get(2,"notifications?after=0")[1]["items"],[])
        self.post(2,f"conversations/{self.room}/notifications",{"mode":"inherit"})
        settings["quiet_until"]=2_000_000_060
        with patch("messenger_features.time.time",return_value=2_000_000_000):
            self.assertEqual(self.post(2,"notification-preferences",settings)[0],200)
            self.assertEqual(self.get(2,"notifications?after=0")[1]["items"],[])
        server.initialize()
        self.assertEqual(self.get(2,"notification-preferences")[1]["quiet_until"],2_000_000_060)
        self.assertEqual(self.get(1,"notification-preferences")[1]["mode"],"all")
        self.assertEqual(self.post(2,"notification-preferences",settings,csrf="bad")[0],403)

    def test_master_mute_overrides_rooms_preserves_rules_and_unread(self):
        public=api.create_channel(self.db,1,1,'Other','public')['id']
        self.post(2,f'conversations/{self.room}/notifications',{'mode':'off'})
        self.post(2,f'conversations/{public}/notifications',{'mode':'all'})
        self.send('master-private')
        wanted=self.send('master-public',room=public)
        status,settings=self.post(2,'notification-preferences',{'mode':'off','sound':True,'quiet_until':0})
        self.assertEqual(status,200)
        self.assertEqual(self.get(2,'notifications?after=0')[1]['items'],[])
        server.initialize()
        self.assertEqual(self.get(2,'notification-preferences')[1],settings)
        self.assertEqual(self.get(1,'notification-preferences')[1]['mode'],'all')
        self.post(2,'notification-preferences',{'mode':'all','sound':True,'quiet_until':0})
        self.assertEqual([n['id'] for n in self.get(2,'notifications?after=0')[1]['items']],[wanted])
        self.assertEqual(self.get(2,'notification-preferences')[1]['channels'],{str(self.room):'off',str(public):'all'})
        with api.transaction(self.db,writing=False) as conn:
            self.assertEqual(conn.execute('SELECT count(*) FROM conversation_reads WHERE user_id=2').fetchone()[0],0)

    def test_directory_contains_active_workspace_members_and_minimal_profiles(self):
        with api.write(self.db) as conn:
            conn.execute("INSERT INTO employee_profiles(user_id,department,job,phone,email) VALUES(1,'경영지원팀','매니저','private-phone','private-email')")
            conn.execute("UPDATE workspace_members SET status='inactive' WHERE user_id=3")
            conn.execute("INSERT INTO users VALUES(4,'outsider','외부 직원','private-password')")
            conn.execute("INSERT INTO workspaces VALUES(2,'Other')")
            conn.execute("INSERT INTO workspace_members VALUES(2,4,'active')")
        status,result=self.get(2,'directory')
        self.assertEqual(status,200)
        self.assertEqual(result['company'],'주식회사 아네시')
        self.assertEqual(result['me'],2)
        self.assertIn(('대표이사','실장','베트남지사'),result['departments'])
        self.assertNotIn(('대표이사','실장','베트남지사(IZEZE)'),result['departments'])
        self.assertEqual({p['id'] for p in result['items']},{1,2})
        for person in result['items']:
            self.assertEqual(set(person),{'id','display_name','department','job','presence'})
        first=next(p for p in result['items'] if p['id']==1)
        self.assertEqual((first['department'],first['job']),('경영지원팀','매니저'))
        self.assertEqual(self.get(3,'directory')[0],404)
        self.assertEqual(self.get(4,'directory')[0],404)
        self.assertEqual(self.get(2,'directory?user_id=4')[0],422)
        self.assertEqual(api.route_get(self.db,'/api/workspaces/1/directory',None)[0],401)

    def test_directory_department_updates_and_reuses_direct_chat(self):
        profile={'display_name':'Minh','department':'베트남지사','job':'매니저','phone':'','email':'','portrait':''}
        self.assertEqual(self.post(2,'my-profile/details',profile)[0],200)
        person=next(p for p in self.get(1,'directory')[1]['items'] if p['id']==2)
        self.assertEqual((person['display_name'],person['department']),('Minh','베트남지사'))
        first=self.post(1,'direct-conversations',{'peer_id':2})
        second=self.post(2,'direct-conversations',{'peer_id':1})
        self.assertEqual(first[1]['id'],second[1]['id'])
        self.assertEqual(self.post(1,'direct-conversations',{'peer_id':2},csrf='bad')[0],403)
        with api.write(self.db) as conn:conn.execute("UPDATE workspace_members SET status='inactive' WHERE user_id=2")
        self.assertEqual(self.post(1,'direct-conversations',{'peer_id':2})[0],404)
        self.assertNotIn(2,{p['id'] for p in self.get(1,'directory')[1]['items']})

    def test_directory_presence_does_not_depend_on_room_membership(self):
        with patch('messenger_features.time.time',return_value=1000):
            self.post(3,'presence',{'client_id':'directory-12345678','conversation_id':None,'active':True,'typing':False})
            member=next(p for p in self.get(2,'directory')[1]['items'] if p['id']==3)
            self.assertEqual(member['presence'],'online')
        with patch('messenger_features.time.time',return_value=1050):
            self.assertEqual(next(p for p in self.get(2,'directory')[1]['items'] if p['id']==3)['presence'],'away')
        with patch('messenger_features.time.time',return_value=1100):
            self.assertEqual(next(p for p in self.get(2,'directory')[1]['items'] if p['id']==3)['presence'],'offline')

    def test_notification_pagination_does_not_drop_unread_events(self):
        for n in range(105): self.send(str(n))
        _,first=self.get(2,"notifications?after=0")
        _,second=self.get(2,f"notifications?after={first['cursor']}")
        self.assertEqual(len(first["items"]),100)
        self.assertEqual(len(second["items"]),5)

    def test_read_receipts_presence_and_typing_follow_membership_and_expire(self):
        mid=self.send("read")
        api.mark_read(self.db,1,self.room,2,mid)
        data={"client_id":"client-123456789012","conversation_id":self.room,"active":True,"typing":True}
        with patch("messenger_features.time.time",return_value=1000):
            self.assertEqual(self.post(2,"presence",data)[0],200)
            _,live=self.get(1,f"conversations/{self.room}/live")
            member=next(p for p in live["members"] if p["id"]==2)
            self.assertEqual((member["presence"],member["typing"],member["last_read_id"]),("online",1,mid))
            self.assertEqual(self.get(3,f"conversations/{self.room}/live")[0],404)
            self.assertEqual(self.post(3,"presence",data)[0],404)
        with patch("messenger_features.time.time",return_value=1010):
            self.assertFalse(next(p for p in self.get(1,f"conversations/{self.room}/live")[1]["members"] if p["id"]==2)["typing"])
        with patch("messenger_features.time.time",return_value=1100):
            self.assertEqual(next(p for p in self.get(1,f"conversations/{self.room}/live")[1]["members"] if p["id"]==2)["presence"],"offline")

    def test_photo_and_file_listing_filters_hidden_files_and_checks_access(self):
        photo=self.send("photo")
        bundle=self.send("album")
        with api.write(self.db) as conn:
            conn.execute("INSERT INTO attachments VALUES(?,?,?,?,?,?)",(photo,"사진.png","image/png",4,"hash",b"test"))
            conn.execute("INSERT INTO album_files VALUES(?,?,?,?,?,?,?)",(bundle,0,"문서.txt","text/plain",4,"hash",b"test"))
            conn.execute("INSERT INTO album_files VALUES(?,?,?,?,?,?,?)",(bundle,1,"그림.png","image/png",4,"hash",b"test"))
        self.assertEqual(len(self.get(2,f"conversations/{self.room}/media?type=image")[1]["items"]),2)
        files=self.get(2,f"conversations/{self.room}/media?type=file")[1]["items"]
        self.assertEqual(files[0]["filename"],"문서.txt")
        self.assertTrue(files[0]["url"].endswith(f"/{bundle}/0"))
        api.modify_content(self.db,1,self.room,photo,2,"messages","hide",{})
        self.assertEqual(len(self.get(2,f"conversations/{self.room}/media")[1]["items"]),2)
        self.assertEqual(len(self.get(1,f"conversations/{self.room}/media")[1]["items"]),3)
        self.assertEqual(self.get(3,f"conversations/{self.room}/media")[0],404)
        self.assertEqual(self.get(2,f"conversations/{self.room}/media?before=bad")[0],422)

    def test_personal_room_is_reusable_and_cannot_be_shared_even_by_admin(self):
        _,room=self.post(1,"personal-conversation",{})
        cid=room["id"]
        self.assertEqual(self.post(1,"personal-conversation",{})[1]["id"],cid)
        self.send("memo","내 메모",room=cid)
        self.assertTrue(next(c for c in api.list_conversations(self.db,1,1)["items"] if c["id"]==cid)["is_personal"])
        for uid in (2,3):
            self.assertNotIn(cid,[c["id"] for c in api.list_conversations(self.db,1,uid)["items"]])
            self.assertEqual(self.get(uid,f"conversations/{cid}/messages")[0],404)
        self.assertEqual(self.post(1,f"channels/{cid}/visibility",{"visibility":"public"})[0],422)
        self.assertEqual(self.post(1,f"channels/{cid}/invitations",{"invitee_id":2})[0],422)
        with self.assertRaises(sqlite3.IntegrityError),api.write(self.db) as conn:
            conn.execute("UPDATE conversations SET kind='public_channel' WHERE id=?",(cid,))

    def test_backup_can_restore_messages_and_retains_only_its_own_snapshots(self):
        self.send("backup","보존할 대화")
        directory=Path(self.temp.name)/"backups"
        directory.mkdir()
        unrelated=directory/"manual-backup.sqlite3"
        unrelated.write_bytes(b"keep")
        for _ in range(3): target=backup_database(self.db,directory,keep=2)
        self.assertEqual(len(list(directory.glob("messenger-backup-*.sqlite3"))),2)
        self.assertEqual(unrelated.read_bytes(),b"keep")
        with closing(sqlite3.connect(target)) as conn:
            self.assertEqual(conn.execute("SELECT body FROM messages").fetchone()[0],"보존할 대화")

    def test_version_changes_when_frontend_or_backend_changes(self):
        root=Path(self.temp.name)
        (root/"features.js").write_text("one")
        first=app_version(root)
        (root/"features.js").write_text("two")
        self.assertNotEqual(first,app_version(root))
        second=app_version(root)
        (root/"server.py").write_text("new backend")
        self.assertNotEqual(second,app_version(root))


if __name__ == "__main__":
    unittest.main()
