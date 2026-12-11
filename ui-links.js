/* Text-only link rendering: preserve the original content, never interpret HTML. */
(() => {
  function safeUrl(value) {
    try { const url = new URL(value); return ['http:','https:'].includes(url.protocol) && url.hostname && !url.username && !url.password && !/[\u0000-\u0020]/u.test(value) ? url.href : null; } catch { return null; }
  }
  function link(value, label = value) {
    const href = safeUrl(value); if (!href) return document.createTextNode(label);
    const a = document.createElement('a'); a.href = href; a.textContent = label;
    a.className = 'messageLink'; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
  }
  function parts(text) {
    const result = []; let last = 0;
    for (const match of text.matchAll(/https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+/giu)) {
      if (match.index && /[\p{L}\p{N}_@]/u.test(text[match.index-1])) continue;
      let value = match[0].replace(/[.,!?;:。！，？；：]+$/u, '');
      for (const [open, close] of [['(',')'],['[',']'],['{','}']]) {
        while (value.endsWith(close) && value.split(close).length > value.split(open).length) value = value.slice(0,-1);
      }
      const href = /^www\./i.test(value) ? 'https://' + value : value;
      if (!safeUrl(href)) continue;
      if (match.index > last) result.push({text:text.slice(last,match.index)});
      result.push({text:value, href}); last = match.index + value.length;
    }
    if (last < text.length) result.push({text:text.slice(last)});
    return result;
  }
  function append(element, text) { for (const part of parts(text)) element.append(part.href ? link(part.href,part.text) : document.createTextNode(part.text)); }
  function formatted(element, text) {
    for (const part of parts(text)) {
      if (part.href) { element.append(link(part.href,part.text)); continue; }
      let position = 0;
      for (const match of part.text.matchAll(/\*\*([^*\n]+)\*\*|`([^`\n]+)`/gu)) {
        element.append(document.createTextNode(part.text.slice(position,match.index)));
        const node = document.createElement(match[1] === undefined ? 'code' : 'strong');
        node.textContent = match[1] === undefined ? match[2] : match[1]; element.append(node); position = match.index + match[0].length;
      }
      element.append(document.createTextNode(part.text.slice(position)));
    }
  }
  function set(element, text) { element.replaceChildren(); append(element,text); return element; }
  window.MessengerLinks = {parts,link,set,append,formatted,safeUrl};
})();
