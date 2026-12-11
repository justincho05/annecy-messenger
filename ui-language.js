/* Only explicit interface strings are translated. Chat, names and input values stay intact. */
const uiLanguage = window.messengerLocale?.language || 'ko';
const uiLocale = ({'zh-CN':'zh-Hans','zh-TW':'zh-Hant',tl:'fil'})[uiLanguage] || uiLanguage;
function uiText(source, ...values) {
  source = String(source ?? '');
  const candidate = window.messengerLocale?.messages?.[source];
  const translated = typeof candidate === 'string' ? candidate : source;
  return translated.replace(/\{(\d+)\}/g, (token, index) => index < values.length ? String(values[index]) : token);
}
// Runs once, before the application inserts any employee names, messages or files.
(() => {
  document.documentElement.lang = uiLocale;
  document.documentElement.dir = uiLanguage === 'ar' ? 'rtl' : 'ltr';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (node.parentElement.closest('script,style,textarea')) continue;
    const source = node.textContent.trim();
    if (source && window.messengerLocale?.messages?.[source]) node.textContent = node.textContent.replace(source, () => uiText(source));
  }
  for (const element of document.querySelectorAll('[aria-label],[title],[placeholder]')) {
    for (const name of ['aria-label','title','placeholder']) {
      const source = element.getAttribute(name);
      if (source) element.setAttribute(name, uiText(source));
    }
  }
  document.title = uiText(document.title);
  for (const input of document.querySelectorAll('textarea,input:not([type=checkbox]):not([type=radio])')) input.dir = 'auto';
})();
