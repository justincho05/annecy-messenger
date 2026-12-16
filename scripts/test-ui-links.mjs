import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const window = {};
const document = {
  createTextNode: text => ({textContent:text}),
  createElement: tagName => ({tagName,textContent:''}),
};
vm.runInNewContext(readFileSync(new URL('../ui-links.js',import.meta.url),'utf8'),{window,document,URL});
const links = window.MessengerLinks;
const cases = [
  ['주소 https://example.com/a?x=1&y=2 입니다.',['https://example.com/a?x=1&y=2']],
  ['(https://en.wikipedia.org/wiki/Annecy).',['https://en.wikipedia.org/wiki/Annecy']],
  ['https://example.com/wiki/A_(B)',['https://example.com/wiki/A_(B)']],
  ['www.example.com, http://172.30.1.98:18769/',['https://www.example.com','http://172.30.1.98:18769/']],
  ['https://example.com/한글?이름=현우',['https://example.com/한글?이름=현우']],
  ['https://example.com/@직원 @직원',['https://example.com/@직원']],
  ['javascript:alert(1) data:text/html,evil file:///secret',[]],
  ['email@www.example.com nopehttps://example.com',[]],
  ['<img src=x onerror=alert(1)> https://example.com',['https://example.com']],
];
for(const [text,expected] of cases){
  const parts=Array.from(links.parts(text));
  assert.equal(parts.map(p=>p.text).join(''),text,'Original content must be preserved');
  assert.deepEqual(parts.filter(p=>p.href).map(p=>p.href),expected);
}
assert.equal(links.safeUrl('https://user:password@example.com'),null);
assert.equal(links.safeUrl('https://example.com/\nscript'),null);
const a=links.link('https://example.com','<b>literal text</b>');
assert.equal(a.tagName,'a');assert.equal(a.textContent,'<b>literal text</b>');
assert.equal(a.target,'_blank');assert.equal(a.rel,'noopener noreferrer');
assert.equal(links.link('javascript:alert(1)','unsafe').textContent,'unsafe');
const rendered=[]; links.formatted({append:node=>rendered.push(node)},'**강조**와 `값` <img src=x onerror=alert(1)>');
assert.deepEqual(rendered.filter(n=>n.tagName).map(n=>n.tagName),['strong','code']);
assert.equal(rendered.map(n=>n.textContent).join(''),'강조와 값 <img src=x onerror=alert(1)>');
console.log('Message links preserve original text, handle punctuation and reject unsafe schemes.');
