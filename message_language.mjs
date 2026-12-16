import {detect} from 'tinyld/heavy';

// Ignore opaque tokens for detection only. The original text is always returned intact.
const opaque = /https?:\/\/\S+|www\.\S+|\S+@\S+|@[\p{L}\p{N}_.-]+|`[^`\n]*`/giu;
const greetings = new Map([
  ['en', /^(?:hi|hey|hello|yes|no|ok(?:ay)?|thanks?|thank you|good (?:morning|night)|see you)$/i],
  ['fr', /^(?:bonjour|bonsoir|salut|merci(?: beaucoup)?|oui|non)$/i],
  ['ru', /^(?:привет|да|нет|спасибо|хорошо)$/iu],
  ['vi', /^(?:xin chào|chào|cảm ơn|vâng)$/iu],
  ['pl', /^(?:cześć|dzięki|dziękuję|tak|nie)$/iu]
]);

export function isTargetLanguage(body, target, names=[]) {
  let text = body.normalize('NFC').replace(opaque,' ').trim();
  // A co-worker's name written in a different script does not change the language of a sentence.
  for (const name of names) {
    text = text.replace(new RegExp('(?<![\\p{L}\\p{N}])'+RegExp.escape(name)+'(?![\\p{L}\\p{N}])','gu'),' ');
  }
  if (!/\p{L}/u.test(text)) return true;
  const language = target.split('-')[0];
  const words = text.replace(/[^\p{L}\p{M}]+/gu,' ').trim();
  for (const [code, pattern] of greetings) if (pattern.test(words)) return language === code;

  // Korean messages often contain product codes, initials and acronyms such as A안 and AI.
  if (/\p{Script=Hangul}/u.test(text)) {
    if (language !== 'ko') return false;
    const rest = text.replace(/\p{Script=Hangul}+|\b[A-Z]{1,8}\b/gu,'');
    if (!/\p{L}/u.test(rest)) return true;
    // Keep a single product or personal name in a Korean sentence, but not a foreign greeting.
    const other = rest.match(/\p{L}+/gu) ?? [];
    return other.length === 1 && /^[a-z]+$/i.test(other[0]) &&
      !greetings.get('en').test(other[0]) && (text.match(/\p{Script=Hangul}/gu) ?? []).length >= 3;
  }
  if (language === 'ko') return false;
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return language === 'ja';
  if (/\p{Script=Han}/u.test(text)) return language === 'zh';
  if (/\p{Script=Devanagari}/u.test(text)) {
    return language === (/(?:छ[न्ौ]?|हुन्छ|को|लाई|गर्छु|धन्यवाद छ)(?=\s|$|[।.!?])/u.test(text) ? 'ne' : 'hi');
  }
  if (language === 'uz' && /\b(?:salom|rahmat|bugun|ertaga|uchrashuv|yuboraman)\b|[og][ʻ‘’']/iu.test(text)) return true;
  return detect(text) === language;
}
