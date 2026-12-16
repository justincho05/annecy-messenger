import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let count = 0;
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
  if (/\bsrc\s*=/i.test(match[1])) continue;
  new vm.Script(match[2], { filename: `index.html script ${++count}` });
}
if (!count) throw new Error('No inline application script found');
for (const file of ['board-polls.js', 'channel-board.js', 'features.js', 'ui-icons.js', 'ai-features.js', 'ui-language.js', 'workspace-ui.js', 'ui-surfaces.js', 'directory-model.js', 'team-directory.js', 'ai-search.js', 'ui-links.js']) {
  new vm.Script(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { filename: file });
}
console.log(`JavaScript syntax OK: ${count} inline script(s) and all application scripts`);
