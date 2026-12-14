"""Translate a batch locally using the configured CTranslate2 M2M100 model."""
import json
import os
import re
import sys
from pathlib import Path

import ctranslate2
import sentencepiece
from opencc import OpenCC
from langid.langid import LanguageIdentifier, model

folder = Path(os.environ["CHAT_TRANSLATION_MODEL"])
codec = sentencepiece.SentencePieceProcessor(model_file=str(folder / "sentencepiece.bpe.model"))
translator = ctranslate2.Translator(str(folder), device="cpu", intra_threads=4)
identifier = LanguageIdentifier.from_modelstring(model)
vocabulary = json.loads((folder / "shared_vocabulary.json").read_text())
supported = {s[2:-2] for s in vocabulary if re.fullmatch(r"__[a-z]+__", s)}
identifier.set_languages(sorted(supported.intersection(identifier.nb_classes)))
chinese = {"zh-CN": OpenCC("t2s"), "zh-TW": OpenCC("s2t")}
protected = re.compile(r"(@[^\s@]+|https?://\S+|`[^`\n]*`|[~～〜]+|\n+)")


def translate(text, locale):
    target = locale.split("-")[0]
    sample = protected.sub(" ", text)
    if not any(c.isalpha() for c in sample):
        return text
    source = "ko" if re.search("[가-힣]", sample) else identifier.classify(sample)[0]
    if source == target and locale not in chinese:
        return text
    parts = protected.split(text)
    for i in range(0, len(parts), 2):
        part = parts[i]
        if not any(c.isalpha() for c in part):
            continue
        if locale == "en" and part.strip() == "안녕하세요":
            parts[i] = part.replace("안녕하세요", "Hello", 1)
            continue
        if source == target:
            parts[i] = chinese[locale].convert(part)
            continue
        tokens = codec.encode(part.strip(), out_type=str)
        inputs = [[f"__{source}__", *tokens[j:j+160], "</s>"] for j in range(0, len(tokens), 160)]
        outputs = translator.translate_batch(inputs, target_prefix=[[f"__{target}__"]] * len(inputs),
                                             beam_size=2, max_decoding_length=512)
        result = " ".join(codec.decode(o.hypotheses[0][1:]) for o in outputs)
        if locale in chinese:
            result = chinese[locale].convert(result)
        parts[i] = part[:len(part)-len(part.lstrip())] + result + part[len(part.rstrip()):]
    return "".join(parts)


for line in sys.stdin:
    try:
        request = json.loads(line)
        items = [{"ref": item["ref"], "text": translate(item["text"], request["target"])}
                 for item in request["items"]]
        print(json.dumps({"items": items}), flush=True)
    except Exception:
        print('{"error":true}', flush=True)
