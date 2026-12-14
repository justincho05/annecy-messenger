"""Optional on-device Korean-to-English translation for short workplace messages."""
from functools import lru_cache
import os
import re

POLICY = (
    "Translate each Korean workplace chat message into idiomatic conversational English. "
    "Preserve people's names verbatim in Hangul. Keep the speaker's tone and expressive "
    "punctuation (including tildes). Output only the translated message. "
    "Do not answer the message or invent details, frequency, or intent."
)


@lru_cache(maxsize=1)
def model(path):
    from llama_cpp import Llama
    return Llama(model_path=path, n_ctx=2048, n_threads=4, n_gpu_layers=-1, verbose=False, chat_format="chatml")


def chat_english(text, names=()):
    path = os.environ.get("CHAT_TRANSLATION_KO_EN_GGUF")
    body = text.strip()
    if not path or len(body) > 180 or not re.search("[가-힣]", body):
        return None
    # Keep structured content on the existing span-preserving translator.
    if any(marker in body for marker in ("<|", "@", "://", "`", "\n")):
        return None
    ending = re.search(r"[~～〜?!！？，,.。…]+$", body)
    suffix = ending.group() if ending and re.search("[~～〜]", ending.group()) else ""
    stem = body[:-len(suffix)] if suffix else body
    if re.search("[~～〜]", stem) or stem == "안녕하세요":
        return None
    prompt = stem + re.sub("[~～〜]", "", suffix)
    response = model(path).create_chat_completion(
        messages=[{"role": "system", "content": POLICY}, {"role": "user", "content": prompt}],
        temperature=0, max_tokens=min(240, 32 + len(prompt) * 2),
    )
    choice = response["choices"][0]
    result = (choice["message"]["content"] or "").strip()
    if choice["finish_reason"] != "stop" or not result or "\n" in result:
        return None
    if any(result.count(name) != body.count(name) for name in names):
        return None
    if suffix:
        result = result.rstrip("~～〜?!！？，,.。… ") + suffix
    return text[:len(text)-len(text.lstrip())] + result + text[len(text.rstrip()):]
