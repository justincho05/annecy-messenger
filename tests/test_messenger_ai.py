import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import messenger_ai as ai
import messenger_api as api
import server


class MessengerAITest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = Path(temp.name) / 'ai.sqlite3'
        db_patch = patch.object(server, 'DB', self.db)
        db_patch.start()
        self.addCleanup(db_patch.stop)
        server.initialize()
        with api.write(self.db) as conn:
            for uid in (1, 2, 3, 4):
                conn.execute('INSERT INTO users VALUES(?,?,?,?)', (uid, str(uid), 'User ' + str(uid), 'test'))
                conn.execute('INSERT INTO workspace_members VALUES(1,?,?)', (uid, 'inactive' if uid == 4 else 'active'))
        self.room = api.create_channel(self.db, 1, 1, 'Team', 'private')['id']
        _, invitation = api.invite_member(self.db, 1, self.room, 1, 2)
        api.accept_invitation(self.db, 1, invitation['id'], 2)
        ai.RECENT.clear()

    def get(self, path, uid=2):
        return api.route_get(self.db, '/api/workspaces/1/' + path, api.Session(uid, 'test-csrf'))

    def post(self, path, data, uid=2, csrf='test-csrf'):
        return api.route_post(self.db, '/api/workspaces/1/' + path, api.Session(uid, 'test-csrf'), csrf, json.dumps(data).encode())

    def send(self, body='Hello', uid=1, room=None):
        import uuid
        return api.send_message(self.db, 1, room or self.room, uid, str(uuid.uuid4()), body)[1]['id']

    def translate(self, mid, uid=2, kind='message', room=None):
        return self.post(f'conversations/{room or self.room}/ai/translations', {'items': [{'kind': kind, 'id': mid}]}, uid)

    def snapshot(self, uid=2):
        status, page = self.get(f'conversations/{self.room}/messages?after_id=0&limit=100', uid)
        self.assertEqual(status, 200)
        return page['unread_snapshot']

    def summarize(self, token, uid=2, room=None):
        return self.post(f'conversations/{room or self.room}/ai/unread-summary', {'snapshot': token}, uid)

    @staticmethod
    def fake_translation(db, uid, task, instruction, data, schema):
        return {'items': [{'ref': row['ref'], 'text': 'Translated: ' + row['text']} for row in data]}

    @staticmethod
    def fake_summary(db, uid, task, instruction, data, schema):
        return {'highlights': [{'text': row['body'], 'message_ids': [row['id']]} for row in data[:8]],
                'decisions': [], 'actions': [], 'open_questions': []}

    def test_preferences_are_private_persisted_and_validated(self):
        self.assertFalse(self.get('ai/preferences')[1]['auto_translate'])
        for language in ('en', 'vi', 'ru', 'fr', 'pl'):
            self.assertEqual(self.post('ai/preferences', {'language': language, 'auto_translate': True})[0], 200)
        server.initialize()
        self.assertEqual(self.get('ai/preferences')[1]['language'], 'pl')
        self.assertEqual(self.get('ai/preferences', 1)[1]['language'], 'ko')
        for value in ({'language': 'xx', 'auto_translate': True}, {'language': 'en', 'auto_translate': 1},
                      {'language': ['en'], 'auto_translate': True}, {'language': 'en', 'auto_translate': True, 'user_id': 1}):
            self.assertEqual(self.post('ai/preferences', value)[0], 422)
        self.assertEqual(self.post('ai/preferences', {'language': 'en', 'auto_translate': True}, csrf='wrong')[0], 403)
        self.assertEqual(self.get('ai/preferences', 4)[0], 404)

    def test_local_settings_do_not_override_environment_or_execute_content(self):
        local = self.db.parent / '.env.local'
        local.write_text('OPENAI_API_KEY=test-only\nCHAT_AI_MODEL="local-model"\nexport CHAT_AI_ENABLED=0\nUNRELATED_SETTING=ignored\n', encoding='utf-8')
        with patch.dict(os.environ, {'CHAT_AI_MODEL': 'environment-model'}, clear=True):
            ai.load_local_settings(self.db.parent)
            self.assertEqual(os.environ['OPENAI_API_KEY'], 'test-only')
            self.assertEqual(os.environ['CHAT_AI_MODEL'], 'environment-model')
            self.assertEqual(os.environ['CHAT_AI_ENABLED'], '0')
            self.assertNotIn('UNRELATED_SETTING', os.environ)
        local.write_bytes(b'\xff')
        ai.load_local_settings(self.db.parent)  # Invalid optional file must not break chat.

    def test_key_absent_disables_only_ai_and_migration_preserves_chat(self):
        mid = self.send('Keep existing conversation')
        server.initialize()
        with patch.dict(os.environ, {'OPENAI_API_KEY': ''}):
            self.assertFalse(self.get('ai/preferences')[1]['available'])
            self.assertEqual(self.translate(mid)[0], 503)
            self.assertEqual(self.snapshot()['count'], 1)
            self.assertEqual(self.get(f'conversations/{self.room}/messages')[1]['items'][0]['body'], 'Keep existing conversation')
        self.assertGreater(self.send('Chat remains usable'), mid)

    def test_auth_csrf_and_room_permissions_checked_before_provider(self):
        mid = self.send()
        path = f'/api/workspaces/1/conversations/{self.room}/ai/translations'
        data = json.dumps({'items': [{'kind': 'message', 'id': mid}]}).encode()
        other = api.create_channel(self.db, 1, 1, 'Secret', 'private')['id']
        secret = self.send('Secret', room=other)
        with patch.object(ai, 'generate') as provider:
            self.assertEqual(api.route_post(self.db, path, None, None, data)[0], 401)
            self.assertEqual(api.route_post(self.db, path, api.Session(2, 'csrf'), 'wrong', data)[0], 403)
            for uid in (3, 4):
                self.assertEqual(self.translate(mid, uid)[0], 404)
            self.assertEqual(self.translate(secret)[0], 404)
            self.assertEqual(self.translate(secret, room=other)[0], 404)
            provider.assert_not_called()

    def test_translation_cache_edits_language_and_original_integrity(self):
        mid = self.send('Original text')
        with patch.object(ai, 'generate', side_effect=self.fake_translation) as provider:
            first = self.translate(mid)
            self.assertEqual(first[0], 200)
            self.assertEqual(first[1]['items'][0]['text'], 'Translated: Original text')
            self.assertEqual(self.translate(mid), first)
            self.assertEqual(provider.call_count, 1)
            self.assertEqual(self.get(f'conversations/{self.room}/messages')[1]['items'][0]['body'], 'Original text')
            api.modify_content(self.db, 1, self.room, mid, 1, 'messages', 'edit', {'body': 'Updated original'})
            self.assertEqual(self.translate(mid)[1]['items'][0]['body'], 'Updated original')
            self.post('ai/preferences', {'language': 'vi', 'auto_translate': True})
            self.assertEqual(self.translate(mid)[1]['language'], 'vi')
            self.assertEqual(provider.call_count, 3)

    def test_hidden_deleted_messages_and_replies_never_sent(self):
        mid = self.send('Parent')
        with api.write(self.db) as conn:
            reply = conn.execute('INSERT INTO thread_replies(parent_id,author_id,request_key,body) VALUES(?,?,?,?)',
                                 (mid, 1, 'reply-test', 'Reply')).lastrowid
        with patch.object(ai, 'generate', side_effect=self.fake_translation) as provider:
            self.assertEqual(self.translate(reply, kind='reply')[1]['items'][0]['body'], 'Reply')
            api.modify_content(self.db, 1, self.room, mid, 2, 'messages', 'hide', {})
            for item, kind in ((mid, 'message'), (reply, 'reply')):
                self.assertEqual(self.translate(item, kind=kind)[1]['items'], [])
            self.assertEqual(provider.call_count, 1)
            self.assertEqual(self.snapshot()['count'], 0)
            self.assertEqual(self.translate(mid, uid=1)[1]['items'][0]['body'], 'Parent')
            api.modify_content(self.db, 1, self.room, mid, 1, 'messages', 'delete', {})
            self.assertEqual(self.translate(mid, uid=1)[1]['items'], [])

    def test_invalid_translation_input_and_output_are_rejected(self):
        mid = self.send()
        for items in ([], [{'kind': 'message', 'id': True}], [{'kind': 'message', 'id': mid}] * 2,
                      [{'kind': 'message', 'id': mid, 'body': 'Spoofed source'}]):
            self.assertEqual(self.post(f'conversations/{self.room}/ai/translations', {'items': items})[0], 422)
        ref = 'message:' + str(mid)
        for output in (None, {}, {'items': []}, {'items': [{'ref': 'message:9999', 'text': 'Wrong'}]},
                       {'items': [{'ref': ref, 'text': 'ok'}] * 2}, {'items': [{'ref': ref, 'text': ''}]}):
            with patch.object(ai, 'generate', return_value=output):
                self.assertEqual(self.translate(mid)[0], 502)

    def test_membership_and_sources_rechecked_after_provider(self):
        mid = self.send()
        def change(*args):
            api.modify_content(self.db, 1, self.room, mid, 2, 'messages', 'hide', {})
            return self.fake_translation(*args)
        with patch.object(ai, 'generate', side_effect=change):
            self.assertEqual(self.translate(mid)[0], 409)
        mid = self.send('Still visible')
        def revoke(*args):
            with api.write(self.db) as conn:
                conn.execute("UPDATE workspace_members SET status='inactive' WHERE user_id=2")
            return self.fake_translation(*args)
        with patch.object(ai, 'generate', side_effect=revoke):
            self.assertEqual(self.translate(mid)[0], 404)
        with api.transaction(self.db, writing=False) as conn:
            self.assertEqual(conn.execute('SELECT count(*) FROM ai_cache').fetchone()[0], 0)

    def test_unread_snapshot_survives_mark_read_excludes_own_hidden_and_new(self):
        old = self.send('Previously read')
        api.mark_read(self.db, 1, self.room, 2, old)
        wanted = self.send('Unread decision')
        self.send('My own message', uid=2)
        hidden = self.send('Hidden message')
        api.modify_content(self.db, 1, self.room, hidden, 2, 'messages', 'hide', {})
        snap = self.snapshot()
        self.assertEqual(snap['count'], 1)
        api.mark_read(self.db, 1, self.room, 2, hidden)
        self.send('Arrived after opening')
        with patch.object(ai, 'generate', side_effect=self.fake_summary) as provider:
            status, result = self.summarize(snap['token'])
            self.assertEqual(status, 200)
            self.assertEqual([s['id'] for s in result['sources']], [wanted])
            self.assertEqual(self.summarize(snap['token'])[1], result)
            self.assertEqual(provider.call_count, 1)

    def test_snapshot_scope_tampering_expiry_and_restart(self):
        self.send()
        token = self.snapshot()['token']
        with patch.object(ai, 'generate') as provider:
            for bad in (None, [], 'bad', token + 'bad', 'a' * 600):
                self.assertEqual(self.summarize(bad)[0], 409)
            self.assertEqual(self.summarize(token, uid=1)[0], 409)
            other = api.create_channel(self.db, 1, 2, 'Other', 'private')['id']
            self.assertEqual(self.summarize(token, room=other)[0], 409)
            with patch.object(ai.time, 'time', return_value=ai.time.time() + 3601):
                self.assertEqual(self.summarize(token)[0], 409)
            with patch.object(ai, 'SNAPSHOT_KEY', b'a different process signing key'):
                self.assertEqual(self.summarize(token)[0], 409)
            provider.assert_not_called()

    def test_summary_pagination_validation_and_source_changes(self):
        ids = [self.send(str(n)) for n in range(5)]
        token = self.snapshot()['token']
        with patch.object(ai, 'MAX_SUMMARY_MESSAGES', 2), patch.object(ai, 'generate', side_effect=self.fake_summary):
            _, first = self.summarize(token)
            self.assertEqual((first['count'], first['total'], first['partial']), (2, 5, True))
            _, second = self.summarize(first['next_snapshot'])
            _, third = self.summarize(second['next_snapshot'])
            self.assertEqual([s['id'] for r in (first, second, third) for s in r['sources']], ids)
            self.assertFalse(third['partial'])
        invalid = {'highlights': [{'text': 'Invented decision', 'message_ids': [99999]}], 'decisions': [], 'actions': [], 'open_questions': []}
        with patch.object(ai, 'generate', return_value=invalid):
            self.assertEqual(self.summarize(token)[0], 502)
        def change(*args):
            api.modify_content(self.db, 1, self.room, ids[0], 1, 'messages', 'edit', {'body': 'Changed'})
            return self.fake_summary(*args)
        with patch.object(ai, 'generate', side_effect=change):
            self.assertEqual(self.summarize(token)[0], 409)

    def dated_message(self, stamp, body='Dated message', uid=1, parent=None):
        import uuid
        with api.write(self.db) as conn:
            if parent is not None:
                return conn.execute('INSERT INTO thread_replies(parent_id,author_id,request_key,body,created_at) VALUES(?,?,?,?,?)',
                                    (parent, uid, str(uuid.uuid4()), body, stamp)).lastrowid
            return conn.execute('INSERT INTO messages(workspace_id,conversation_id,sender_id,client_message_id,body,created_at) VALUES(1,?,?,?,?,?)',
                                (self.room, uid, str(uuid.uuid4()), body, stamp)).lastrowid

    def period(self, start='2026-12-11T00:00:00+09:00', end='2026-12-12T00:00:00+09:00', token=None, uid=2, **kwargs):
        data = {'start': None if token else start, 'end': None if token else end, 'snapshot': token}
        return self.post(f'conversations/{self.room}/ai/period-summary', data, uid=uid, **kwargs)

    def test_period_uses_local_day_boundaries_includes_own_and_replies(self):
        before = self.dated_message('2026-12-10 14:59:59', 'Outside period')
        start = self.dated_message('2026-12-10 15:00:00', 'Own read message', uid=2)
        reply = self.dated_message('2026-12-10 15:00:00', 'Reply to an older parent', parent=before)
        last = self.dated_message('2026-12-11 14:59:59', 'Last second')
        self.dated_message('2026-12-11 15:00:00', 'Next day')
        api.mark_read(self.db, 1, self.room, 2, last)
        with patch.object(ai, 'generate', side_effect=self.fake_summary) as provider:
            status, result = self.period()
            self.assertEqual(status, 200)
            self.assertEqual([s['id'] for s in result['sources']], [-reply, start, last])
            self.assertEqual(result['sources'][0]['parent_id'], before)
            self.assertEqual(provider.call_args.args[2], 'period_summary')
            self.assertEqual(self.period()[1], result)
            self.assertEqual(provider.call_count, 1)
        # A 23-hour DST day is represented by the actual offsets at its two boundaries.
        self.dated_message('2026-03-08 05:00:00', 'DST start')
        self.dated_message('2026-03-09 03:59:59', 'DST end')
        self.dated_message('2026-03-09 04:00:00', 'Next DST day')
        with patch.object(ai, 'generate', side_effect=self.fake_summary):
            self.assertEqual(self.period('2026-03-08T00:00:00-05:00', '2026-03-09T00:00:00-04:00')[1]['count'], 2)

    def test_period_permissions_invalid_dates_and_empty_range(self):
        self.dated_message('2026-12-11 00:00:00')
        path = f'/api/workspaces/1/conversations/{self.room}/ai/period-summary'
        with patch.object(ai, 'generate') as provider:
            self.assertEqual(api.route_post(self.db, path, None, None, b'{}')[0], 401)
            self.assertEqual(self.period(csrf='wrong')[0], 403)
            for uid in (3, 4): self.assertEqual(self.period(uid=uid)[0], 404)
            for start, end in [(None, None), ([], 'bad'), ('2026-12-11', '2026-12-12'),
                               ('2026-12-11T00:00:00Z', '2026-12-11T00:00:00Z'),
                               ('2026-12-12T00:00:00Z', '2026-12-11T00:00:00Z'),
                               ('2026-02-30T00:00:00Z', '2026-03-01T00:00:00Z')]:
                self.assertEqual(self.period(start, end)[0], 422)
            for token in ('bad', 'a'*1100, self.snapshot()['token']):
                self.assertEqual(self.period(token=token)[0], 409)
            status, empty = self.period('2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z')
            self.assertEqual((status, empty['count'], empty['next_snapshot']), (200, 0, None))
            provider.assert_not_called()

    def test_period_hides_deleted_content_and_rechecks_after_generation(self):
        parent = self.dated_message('2026-12-11 00:00:00', 'Visible parent')
        reply = self.dated_message('2026-12-11 00:01:00', 'Hidden reply', parent=parent)
        hidden = self.dated_message('2026-12-11 00:00:00', 'Hidden parent')
        self.dated_message('2026-12-11 00:02:00', 'Hidden parent reply', parent=hidden)
        deleted = self.dated_message('2026-12-11 00:00:00', 'Deleted message')
        api.modify_content(self.db, 1, self.room, reply, 2, 'thread_replies', 'hide', {})
        api.modify_content(self.db, 1, self.room, hidden, 2, 'messages', 'hide', {})
        with api.write(self.db) as conn:
            conn.execute("INSERT INTO content_changes VALUES('messages',?,NULL)", (deleted,))
        with patch.object(ai, 'generate', side_effect=self.fake_summary):
            self.assertEqual([s['id'] for s in self.period()[1]['sources']], [parent])
        api.modify_content(self.db, 1, self.room, parent, 1, 'messages', 'edit', {'body': 'New version'})
        def change(*args):
            api.modify_content(self.db, 1, self.room, parent, 2, 'messages', 'hide', {})
            return self.fake_summary(*args)
        with patch.object(ai, 'generate', side_effect=change):
            self.assertEqual(self.period()[0], 409)
        self.dated_message('2026-12-11 01:00:00', 'Before permission revoked')
        def revoke(*args):
            api.remove_member(self.db, 1, self.room, 1, 2)
            return self.fake_summary(*args)
        with patch.object(ai, 'generate', side_effect=revoke):
            self.assertEqual(self.period()[0], 404)

    def test_period_pagination_freezes_new_content_and_scopes_tokens(self):
        parent = self.dated_message('2026-12-11 00:00:00', 'A' * 1500)
        reply = self.dated_message('2026-12-11 00:01:00', 'B' * 1500, parent=parent)
        last = self.dated_message('2026-12-11 00:02:00', 'C' * 1500)
        with patch.object(ai, 'MAX_SUMMARY_CHARS', 2000), patch.object(ai, 'generate', side_effect=self.fake_summary):
            _, first = self.period()
            self.assertEqual((first['count'], first['total'], first['partial']), (1, 3, True))
            token = first['next_snapshot']
            self.dated_message('2026-12-11 00:01:30', 'Arrived later')
            self.dated_message('2026-12-11 00:01:30', 'New reply', parent=parent)
            _, second = self.period(token=token)
            _, third = self.period(token=second['next_snapshot'])
            self.assertEqual([s['id'] for result in (first, second, third) for s in result['sources']], [parent, -reply, last])
            self.assertIsNone(third['next_snapshot'])
        with patch.object(ai, 'generate') as provider:
            self.assertEqual(self.period(token=token + 'bad')[0], 409)
            self.assertEqual(self.period(token=token, uid=1)[0], 409)
            other = api.create_channel(self.db, 1, 2, 'Other period', 'private')['id']
            self.assertEqual(self.post(f'conversations/{other}/ai/period-summary', {'start': None, 'end': None, 'snapshot': token})[0], 409)
            with patch.object(ai.time, 'time', return_value=ai.time.time() + 3601):
                self.assertEqual(self.period(token=token)[0], 409)
            with patch.object(ai, 'SNAPSHOT_KEY', b'restarted'):
                self.assertEqual(self.period(token=token)[0], 409)
            provider.assert_not_called()

    def test_period_rejects_invented_reply_citations(self):
        parent = self.dated_message('2026-12-11 00:00:00')
        self.dated_message('2026-12-11 00:01:00', parent=parent)
        invalid = {'highlights': [{'text': 'Unsupported', 'message_ids': [-999999]}], 'decisions': [], 'actions': [], 'open_questions': []}
        with patch.object(ai, 'generate', return_value=invalid):
            self.assertEqual(self.period()[0], 502)

    def test_quotas_and_concurrency(self):
        with patch.dict(os.environ, {'CHAT_AI_DAILY_REQUEST_LIMIT': '2'}):
            ai.reserve_request(self.db, 1)
            ai.reserve_request(self.db, 2)
            with self.assertRaises(api.ApiError) as error:
                ai.reserve_request(self.db, 2)
            self.assertEqual(error.exception.status, 429)
        ai.RECENT.clear()
        with patch.dict(os.environ, {'CHAT_AI_DAILY_REQUEST_LIMIT': '500'}):
            for _ in range(10): ai.reserve_request(self.db, 2)
            with self.assertRaises(api.ApiError): ai.reserve_request(self.db, 2)
        with patch.object(ai, 'availability', return_value={'available': True}), patch.object(ai.SLOTS, 'acquire', return_value=False):
            with self.assertRaises(api.ApiError) as error:
                ai.generate(self.db, 2, 'test', '', [], {})
            self.assertEqual(error.exception.status, 429)

    @unittest.skipUnless(importlib.util.find_spec('openai'), 'Optional SDK not installed')
    def test_official_sdk_contract_and_sanitized_failures_without_network(self):
        import httpx
        import openai
        requests = []
        answer = {'items': [{'ref': 'message:1', 'text': 'Bonjour'}]}
        mode = ['ok']
        def handler(request):
            requests.append(json.loads(request.content))
            if mode[0] == 'failure':
                return httpx.Response(401, json={'error': {'message': 'do not expose provider detail', 'type': 'auth_error'}})
            return httpx.Response(200, json={'id': 'resp_test', 'object': 'response', 'created_at': 1, 'model': ai.model(),
                'status': 'completed' if mode[0] == 'ok' else 'incomplete',
                'output': [{'id': 'msg_test', 'type': 'message', 'status': 'completed', 'role': 'assistant',
                            'content': [{'type': 'output_text', 'text': json.dumps(answer), 'annotations': []}]}]})
        original_client = openai.OpenAI
        def factory(**kwargs):
            self.assertEqual(kwargs['base_url'], 'https://api.openai.com/v1')
            self.assertEqual(kwargs['max_retries'], 0)
            return original_client(**kwargs, http_client=httpx.Client(transport=httpx.MockTransport(handler)))
        with patch.dict(os.environ, {'OPENAI_API_KEY': 'test-only-not-a-credential', 'CHAT_AI_ENABLED': '1'}), patch.object(openai, 'OpenAI', side_effect=factory):
            self.assertEqual(ai.generate(self.db, 2, 'translation', 'Translate', [], ai.object_schema({})), answer)
            self.assertFalse(requests[0]['store'])
            self.assertEqual(requests[0]['text']['format']['type'], 'json_schema')
            self.assertTrue(requests[0]['text']['format']['strict'])
            for kind in ('failure', 'incomplete'):
                mode[0] = kind
                with self.assertRaises(api.ApiError) as error:
                    ai.generate(self.db, 2, 'translation', 'Translate', [], ai.object_schema({}))
                self.assertEqual(error.exception.status, 503)
                self.assertNotIn('provider detail', str(error.exception))


if __name__ == '__main__':
    unittest.main()
