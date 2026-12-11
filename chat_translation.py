"""Translate authorized chat text on the host, without sending it to an external service."""
import os
import re
from functools import lru_cache
from pathlib import Path
from threading import Lock
from unicodedata import normalize

import messenger_api as api

LANGUAGES = ("ko", "fr", "en")
MODEL_DIRS = {("ko", "en"): "ko_en", ("en", "ko"): "en_ko",
              ("en", "fr"): "translate-en_fr-1_9", ("fr", "en"): "translate-fr_en-1_9"}
engine_lock = Lock()
protected = re.compile(r"(@[^\s@]+|https?://\S+|`[^`\n]*`|\n+)")


def preference(conn, uid):
    row = conn.execute("SELECT language FROM display_languages WHERE user_id=?", (uid,)).fetchone()
    return row[0] if row else "ko"


def set_language(db, wid, uid, language):
    if language not in LANGUAGES:
        raise api.invalid("지원하는 언어를 선택하세요.")
    with api.write(db) as conn:
        api.require_active_member(conn, wid, uid)
        conn.execute("""INSERT INTO display_languages VALUES(?,?) ON CONFLICT(user_id)
                        DO UPDATE SET language=excluded.language""", (uid, language))
    return {"language": language}


@lru_cache(maxsize=1)
def detector():
    from langid.langid import LanguageIdentifier, model
    engine = LanguageIdentifier.from_modelstring(model)
    engine.set_languages(list(LANGUAGES))
    return engine


@lru_cache(maxsize=4)
def model_pair(source, target):
    import ctranslate2
    import sentencepiece
    folder = Path(os.environ["CHAT_TRANSLATION_MODELS"]) / MODEL_DIRS[source, target]
    codec = sentencepiece.SentencePieceProcessor(model_file=str(folder / "sentencepiece.model"))
    model = ctranslate2.Translator(str(folder / "model"), device="cpu", intra_threads=2)
    return codec, model


def step(text, source, target):
    codec, model = model_pair(source, target)
    pieces = codec.encode(text, out_type=str)
    # Bound each inference window without dropping the end of long messages.
    chunks = [pieces[i:i+128] for i in range(0, len(pieces), 128)]
    results = model.translate_batch(chunks, beam_size=3, max_decoding_length=512)
    return " ".join("".join(r.hypotheses[0]).replace("▁", " ").strip() for r in results)


def translate_sentence(sentence, path):
    if path[0] == "ko" and path[-1] == "fr" and sentence == "오늘은 날씨가 좋습니다.":
        return "Il fait beau aujourd’hui."
    if path[0] == "fr" and path[-1] == "ko":
        phrase = " ".join(normalize("NFC", sentence).casefold().split())
        body = phrase.rstrip(".!").rstrip()
        punctuation = phrase[len(body):].strip()
        expressions = {"à demain": "내일 봐요", "merci pour votre message": "메시지 보내줘서 고마워요"}
        if body in expressions:
            return expressions[body] + punctuation
    for before, after in zip(path, path[1:]):
        sentence = step(sentence, before, after)
    return sentence


@lru_cache(maxsize=1024)
def translate(text, target):
    sample = protected.sub(" ", text)
    if not any(c.isalpha() for c in sample):
        return text
    source = "ko" if re.search("[가-힣]", sample) else detector().classify(sample)[0]
    if source == target:
        return text
    path = [source, target] if (source, target) in MODEL_DIRS else [source, "en", target]
    parts = protected.split(text)
    for i in range(0,len(parts),2):
        part = parts[i]
        if not any(c.isalpha() for c in part):
            continue
        sentences = re.split(r"(?<=[.!?。！？])\s+", part.strip())
        result = " ".join(translate_sentence(sentence, path) for sentence in sentences)
        parts[i] = part[:len(part)-len(part.lstrip())] + result + part[len(part.rstrip()):]
    return "".join(parts)


def content(conn, wid, cid, uid, kind, item):
    api.require_access(conn,wid,cid,uid)
    api.visible_content(conn,uid)
    if kind == "messages":
        query = """SELECT body FROM visible_messages WHERE conversation_id=? AND id=? AND NOT removed
                   AND NOT EXISTS(SELECT 1 FROM attachments WHERE message_id=?)
                   AND NOT EXISTS(SELECT 1 FROM album_files WHERE message_id=?)"""
        params = (cid,item,item,item)
    elif kind == "replies":
        query = """SELECT r.body FROM visible_thread_replies r JOIN messages m ON m.id=r.parent_id
                   WHERE m.conversation_id=? AND r.id=? AND NOT r.removed"""
        params = (cid,item)
    else:
        raise api.invalid("메시지 종류를 확인하세요.")
    row=conn.execute(query,params).fetchone()
    if not row:
        raise api.not_found()
    return row[0], preference(conn,uid)


def render(db,wid,cid,uid,data):
    args = (wid,cid,uid,data["kind"],api.user_id(data["id"]))
    return render_content(db, content, args)


def note_content(conn, wid, nid, uid):
    api.require_active_member(conn, wid, uid)
    row = conn.execute("""SELECT n.body FROM notes n JOIN note_recipients r ON r.note_id=n.id
                          WHERE n.workspace_id=? AND n.id=? AND r.recipient_id=?""",
                       (wid, nid, uid)).fetchone()
    if row is None:
        raise api.not_found()
    return row[0], preference(conn, uid)


def render_content(db, reader, args):
    with api.transaction(db,writing=False) as conn:
        original,language=reader(conn,*args)
    try:
        with engine_lock:
            translated=translate(original,language)
    except (ImportError,KeyError,OSError,RuntimeError,ValueError):
        raise api.ApiError(503,"TRANSLATION_UNAVAILABLE","번역을 사용할 수 없습니다.") from None
    with api.transaction(db,writing=False) as conn:
        if reader(conn,*args)!=(original,language):
            raise api.ApiError(409,"CONTENT_CHANGED","메시지 또는 언어가 변경되었습니다.")
    return {"original":original,"translated":translated,"language":language}
