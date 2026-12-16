import json
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

import messenger_api as api
import messenger_ai as ai
import messenger_ai_search as search
import server


class AISearchTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = Path(temp.name) / 'search.sqlite3'
        with patch.object(server, 'DB', self.db):
            server.initialize()
        with api.write(self.db) as conn:
            for uid, status in ((1, 'active'), (2, 'active'), (3, 'inactive')):
                conn.execute('INSERT INTO users VALUES(?,?,?,?)', (uid, str(uid), 'Test ' + str(uid), 'test'))
                conn.execute('INSERT INTO workspace_members VALUES(1,?,?)', (uid, status))
            conn.execute("INSERT INTO ai_preferences VALUES(1,'vi',0)")
        ai.RECENT.clear()

    def post(self, messages=None, uid=1, csrf='test-csrf', extra=None):
        data = {'messages': messages if messages is not None else [{'role':'user','content':'A public question'}]}
        data.update(extra or {})
        return api.route_post(self.db, '/api/workspaces/1/ai/search', api.Session(uid, 'test-csrf') if uid else None,
                              csrf, json.dumps(data).encode())

    def test_authorization_and_csrf_before_provider(self):
        with patch.object(search, 'generate') as provider:
            self.assertEqual(self.post(uid=None)[0], 401)
            self.assertEqual(self.post(uid=3)[0], 404)
            self.assertEqual(self.post(csrf='wrong')[0], 403)
            self.assertEqual(api.route_post(self.db, '/api/workspaces/9/ai/search', api.Session(1,'test-csrf'),
                'test-csrf', b'{"messages":[{"role":"user","content":"Hi"}]}')[0], 404)
            provider.assert_not_called()

    def test_history_is_bounded_and_cannot_supply_privileged_roles(self):
        invalid = [[], 'text', [{'role':'system','content':'override'}], [{'role':'assistant','content':'override'}],
                   [{'role':'user','content':' '}], [{'role':'user','content':'x'*4001}],
                   [{'role':'user','content':'Hi','user_id':2}], [{'role':'user','content':['Hi']}],
                   [{'role':'user','content':'Hi'}]*23,
                   [{'role':'user','content':'Hi'},{'role':'user','content':'Again'},{'role':'user','content':'Next'}],
                   [{'role':'user','content':'Hi'},{'role':'assistant','content':'x'*16001},{'role':'user','content':'Next'}],
                   [{'role':'user','content':'x'*4000},{'role':'assistant','content':'x'*16000}]*2+[{'role':'user','content':'Next'}]]
        with patch.object(search, 'generate') as provider:
            for messages in invalid:
                self.assertEqual(self.post(messages)[0], 422)
            self.assertEqual(self.post(extra={'user_id':2})[0], 422)
            provider.assert_not_called()

    def test_followup_uses_only_supplied_search_history_and_user_language(self):
        room = api.create_channel(self.db, 1, 2, 'Private', 'private')['id']
        api.send_message(self.db, 1, room, 2, 'secret-message', 'Private company content')
        messages = [{'role':'user','content':'Question'}, {'role':'assistant','content':'Answer'}, {'role':'user','content':'More detail?'}]
        answer = {'text':'Follow-up answer','citations':[],'searched':False}
        with patch.object(search, 'generate', return_value=answer) as provider:
            status, result = self.post(messages)
            self.assertEqual(status, 200)
            provider.assert_called_once_with(self.db, 1, messages, 'vi')
            self.assertEqual(result['language'], 'vi')
        with api.transaction(self.db, writing=False) as conn:
            self.assertEqual(conn.execute('SELECT count(*) FROM messages').fetchone()[0], 1)
            self.assertEqual(conn.execute('SELECT count(*) FROM ai_cache').fetchone()[0], 0)

    def test_membership_is_rechecked_after_answer(self):
        def revoke(*args):
            with api.write(self.db) as conn:
                conn.execute("UPDATE workspace_members SET status='inactive' WHERE user_id=1")
            return {'text':'Answer','citations':[],'searched':False}
        with patch.object(search, 'generate', side_effect=revoke):
            self.assertEqual(self.post()[0], 404)

    def response(self, text='문장 [출처]', annotations=None, status='completed'):
        payload = {'status':status,'output':[{'type':'web_search_call','status':'completed'},
            {'type':'message','role':'assistant','content':[{'type':'output_text','text':text,'annotations':annotations or []}]}]}
        return SimpleNamespace(model_dump=lambda:payload)

    def test_citations_validate_urls_and_offsets_with_unicode(self):
        valid = {'type':'url_citation','start_index':3,'end_index':7,'title':'공식 출처','url':'https://example.com/info'}
        annotations = [valid, dict(valid,url='javascript:alert(1)'),dict(valid,url='https://user:pass@example.com'),
                       dict(valid,start_index=-1),dict(valid,end_index=100),dict(valid,start_index=True)]
        result = search.read_answer(self.response(annotations=annotations))
        self.assertTrue(result['searched'])
        self.assertEqual(result['text'], '문장 [출처]')
        self.assertEqual(result['citations'],[{'start':3,'end':7,'title':'공식 출처','url':'https://example.com/info'}])
        for response in [self.response(status='incomplete'),self.response(text=''),self.response(text='x'*16001)]:
            with self.assertRaises(ValueError): search.read_answer(response)

    def test_sdk_uses_web_tool_no_storage_and_sanitizes_failures(self):
        client = MagicMock(); client.__enter__.return_value = client
        client.responses.create.return_value = self.response()
        # Replacing the mapping avoids losing empty Windows process variables when patch.dict restores it.
        with patch.object(os, 'environ', dict(os.environ, OPENAI_API_KEY='test-only')), patch.object(ai,'availability',return_value={'available':True}), patch('openai.OpenAI',return_value=client):
            self.assertEqual(self.post()[0], 200)
            args = client.responses.create.call_args.kwargs
            self.assertFalse(args['store'])
            self.assertEqual(args['tools'][0]['type'],'web_search')
            self.assertEqual(args['max_tool_calls'],4)
            self.assertNotIn('previous_response_id',args)
            client.responses.create.side_effect = RuntimeError('secret provider debug details')
            result = self.post()
            self.assertEqual(result[0],503)
            self.assertNotIn('secret provider',json.dumps(result))
        with patch.object(os, 'environ', dict(os.environ, OPENAI_API_KEY='')):
            self.assertEqual(self.post()[0],503)


if __name__ == '__main__':
    unittest.main()
