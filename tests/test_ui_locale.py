import json
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch

import messenger_ai as ai
import messenger_api as api
from maintenance import app_version
import server
import ui_locale


class InterfaceLanguageTest(unittest.TestCase):
    def test_all_languages_cover_the_same_messages_and_preserve_placeholders(self):
        root = Path(__file__).resolve().parents[1] / 'locales'
        source = json.loads((root / 'ko.json').read_text(encoding='utf-8'))
        for name in ('index.html', 'features.js', 'ui-icons.js', 'ai-features.js', 'workspace-ui.js', 'ui-surfaces.js', 'team-directory.js', 'ai-search.js'):
            code = (root.parent / name).read_text(encoding='utf-8')
            for literal in re.findall(r'uiText\(("(?:[^"\\]|\\.)*")', code):
                self.assertIn(json.loads(literal), source, name)
        self.assertEqual({p.stem for p in root.glob('*.json')}, set(ai.LANGUAGES))
        for language in ai.LANGUAGES:
            translated = json.loads((root / (language + '.json')).read_text(encoding='utf-8'))
            self.assertEqual(set(translated), set(source), language)
            for key, value in translated.items():
                with self.subTest(language=language, message=key):
                    self.assertIsInstance(value, str)
                    self.assertTrue(value.strip())
                    self.assertEqual(sorted(re.findall(r'\{\d+\}', key)), sorted(re.findall(r'\{\d+\}', value)))
                    self.assertEqual(key[:len(key)-len(key.lstrip())], value[:len(value)-len(value.lstrip())])
                    self.assertEqual(key[len(key.rstrip()):], value[len(value.rstrip()):])

    def test_bootstrap_uses_only_the_active_signed_in_employees_language(self):
        with tempfile.TemporaryDirectory() as temp:
            db = Path(temp) / 'language.sqlite3'
            with patch.object(server, 'DB', db):
                server.initialize()
            with api.write(db) as conn:
                for uid in (1, 2, 3):
                    conn.execute('INSERT INTO users VALUES(?,?,?,?)', (uid, str(uid), 'Private name', 'test'))
                    conn.execute('INSERT INTO workspace_members VALUES(1,?,?)', (uid, 'inactive' if uid == 3 else 'active'))
                    conn.execute('INSERT INTO ai_preferences(user_id,language,auto_translate) VALUES(?,?,0)', (uid, 'vi' if uid == 2 else 'en'))
            def read(session):
                text = ui_locale.bootstrap(db, session).decode('utf-8')
                self.assertNotIn('Private name', text)
                return json.loads(text.removeprefix('window.messengerLocale=')[:-1])
            with patch.dict('os.environ', {'CHAT_AI_ENABLED': '0'}, clear=True):
                self.assertEqual(read(api.Session(1, 'test'))['language'], 'en')
                self.assertEqual(read(api.Session(2, 'test'))['language'], 'vi')
                self.assertEqual(read(api.Session(3, 'test')), {'language': 'ko', 'messages': {}})
                self.assertEqual(read(None), {'language': 'ko', 'messages': {}})

    def test_locale_changes_are_part_of_the_deployed_app_version(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / 'locales').mkdir()
            file = root / 'locales' / 'en.json'
            file.write_text('{"저장":"Save"}', encoding='utf-8')
            before = app_version(root)
            file.write_text('{"저장":"Save settings"}', encoding='utf-8')
            self.assertNotEqual(before, app_version(root))


if __name__ == '__main__':
    unittest.main()
