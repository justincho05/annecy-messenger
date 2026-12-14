import os
import unittest
from unittest.mock import patch

from local_chat_english import chat_english


@patch.dict(os.environ, {"CHAT_TRANSLATION_KO_EN_GGUF": "fixture.gguf"})
class ChatEnglishTest(unittest.TestCase):
    @patch("local_chat_english.model")
    def test_question_tone_and_names(self, model):
        choice = {"finish_reason": "stop", "message": {"content": "Can 고현우 see it?"}}
        model.return_value.create_chat_completion.return_value = {"choices": [choice]}
        self.assertEqual(chat_english("고현우 보이나요~~?", ["고현우"]), "Can 고현우 see it~~?")
        choice["message"]["content"] = "Can he see it?"
        self.assertIsNone(chat_english("고현우 보이나요~~?", ["고현우"]))

    @patch("local_chat_english.model")
    def test_preserve_existing_structured_content_and_greeting(self, model):
        for text in ["@고현우 안녕하세요", "https://example.com 확인", "안녕하세요~", "가" * 181]:
            self.assertIsNone(chat_english(text))
        model.assert_not_called()
