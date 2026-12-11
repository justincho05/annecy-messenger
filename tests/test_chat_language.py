import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

import messenger_api as api
import server


class ChatLanguageTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Path(tmp.name) / "chat.sqlite3"
        with patch.object(server, "DB", self.db):
            server.initialize()
        with api.write(self.db) as conn:
            for uid in (1, 2, 3):
                conn.execute("INSERT INTO users VALUES(?,?,?,?)", (uid, str(uid), str(uid), "test"))
                conn.execute("INSERT INTO workspace_members VALUES(1,?,'active')", (uid,))
        self.room = api.open_dm(self.db, 1, 1, 2)[1]["id"]
        self.mid = api.send_message(self.db, 1, self.room, 1, "sample", "안녕하세요")[1]["id"]

    def post(self, uid, path, data):
        return api.route_post(self.db, "/api/workspaces/1/" + path, api.Session(uid,"csrf"),
                              "csrf", json.dumps(data).encode())

    def translation(self, uid):
        return self.post(uid, f"conversations/{self.room}/translation", {"kind":"messages","id":self.mid})

    def test_language_and_visibility(self):
        self.assertEqual(self.post(2, "display-language", {"language":"fr"})[0], 200)
        with patch("chat_translation.translate", return_value="Bonjour") as translate:
            self.assertEqual(self.translation(3)[0], 404)
            translate.assert_not_called()
            self.assertEqual(self.translation(2), (200, {"original":"안녕하세요","translated":"Bonjour","language":"fr"}))
            translate.assert_called_once_with("안녕하세요","fr")
            self.assertEqual(self.translation(1)[1]["language"], "ko")
            api.modify_content(self.db, 1, self.room, self.mid, 2, "messages", "hide", {})
            self.assertEqual(self.translation(2)[0], 404)

    def test_note_translation_is_recipient_scoped(self):
        _, note = api.send_note(self.db, 1, 1, {"key":"note", "recipients":[2], "body":"안녕하세요"})
        path = f"notes/{note['id']}/translation"
        self.post(2, "display-language", {"language":"fr"})
        with patch("chat_translation.translate", return_value="Bonjour") as translate:
            for uid in (1, 3):
                self.assertEqual(self.post(uid, path, {})[0], 404)
            translate.assert_not_called()
            self.assertEqual(self.post(2, path, {}), (200, {"original":"안녕하세요","translated":"Bonjour","language":"fr"}))

    def test_private_bot_demo_and_gpt(self):
        turns = [{"role":"user", "content":"안녕하세요"}]
        with patch.dict("os.environ", {"OPENAI_API_KEY":""}):
            self.assertEqual(self.post(1, "ai-bot", {"turns":turns})[1]["mode"], "demo")
            self.assertEqual(self.post(1, "ai-bot", {"turns":[{"role":"system","content":"x"}]})[0], 422)
        sdk = MagicMock()
        create = sdk.OpenAI.return_value.__enter__.return_value.responses.create
        create.return_value.output_text = "반갑습니다."
        with patch.dict("sys.modules", {"openai":sdk}), patch.dict("os.environ", {"OPENAI_API_KEY":"mock"}):
            self.assertEqual(self.post(1, "ai-bot", {"turns":turns}), (200, {"mode":"gpt","answer":"반갑습니다."}))
        self.assertEqual(create.call_args.kwargs["input"], turns)
        self.assertFalse(create.call_args.kwargs["store"])

    def test_weather_note_in_french(self):
        from chat_translation import translate
        self.assertEqual(translate("오늘은 날씨가 좋습니다.", "fr"), "Il fait beau aujourd’hui.")

    def test_edit_during_translation(self):
        def change(_text, _language):
            api.modify_content(self.db, 1, self.room, self.mid, 1, "messages", "edit", {"body":"수정"})
            return "Old translation"
        with patch("chat_translation.translate", side_effect=change):
            self.assertEqual(self.translation(2)[0], 409)

    def test_french_farewell_is_translated_as_a_complete_sentence(self):
        from chat_translation import translate
        with patch("chat_translation.detector") as detect, patch("chat_translation.step") as step:
            detect.return_value.classify.return_value = ("fr", 1)
            step.side_effect = lambda text, source, target: "Merci" if target=="en" else "감사합니다."
            self.assertEqual(translate("Merci pour votre message. À demain !", "ko"), "메시지 보내줘서 고마워요. 내일 봐요!")
            step.assert_not_called()
            self.assertEqual(translate("Merci pour votre message très détaillé.", "ko"), "감사합니다.")
            self.assertEqual(translate("À demain\u202f!", "ko"), "내일 봐요!")
            self.assertEqual(translate("Reportez la réunion à demain !", "ko"), "감사합니다.")
        translate.cache_clear()
