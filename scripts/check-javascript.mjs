import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let count = 0;
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
  if (/\bsrc\s*=/i.test(match[1])) continue;
  new vm.Script(match[2], { filename: `index.html script ${++count}` });
}
if (!count) throw new Error('No inline application script found');
new vm.Script(readFileSync(new URL('../features.js', import.meta.url), 'utf8'), { filename: 'features.js' });
console.log(`JavaScript syntax OK: ${count} inline script(s), features.js`);
