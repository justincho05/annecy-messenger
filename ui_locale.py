"""Serve bundled interface translations using the signed-in employee's preference."""
import json
from functools import lru_cache
from pathlib import Path

from messenger_api import ApiError, require_active_member, transaction
from messenger_ai import LANGUAGES, preferences

ROOT = Path(__file__).resolve().parent


@lru_cache(maxsize=23)
def catalogue(language):
    if language not in LANGUAGES or language == 'ko':
        return {}
    return json.loads((ROOT / 'locales' / (language + '.json')).read_text(encoding='utf-8'))


def bootstrap(db, session):
    language = 'ko'
    if session:
        try:
            with transaction(db, writing=False) as conn:
                require_active_member(conn, 1, session.user_id)
                language = preferences(conn, session.user_id)['language']
        except ApiError:
            pass
    if language not in LANGUAGES:
        language = 'ko'
    payload = {'language': language, 'messages': catalogue(language)}
    return ('window.messengerLocale=' + json.dumps(payload, ensure_ascii=False).replace('<', '\\u003c') + ';').encode('utf-8')
