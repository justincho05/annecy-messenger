import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const html = read('index.html');
const scripts = Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g), m => m[1]);
const styles = Array.from(html.matchAll(/<link\b[^>]*\bhref="([^"]+\.css)"/g), m => m[1]);

// 실제 브라우저 데이터와 분리해 HTML에 선언된 순서로 스크립트를 실행한다.
function load(storage = new Map()) {
  const nodes = new Map();
  const document = {
    body: { classList: { remove() {}, toggle() {} } },
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, { value: '', addEventListener() {} });
      return nodes.get(selector);
    },
  };
  const context = createContext({
    document, window: {}, structuredClone,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  });
  for (const path of scripts) runInContext(read(path), context, { filename: path });
  return expression => runInContext(expression, context);
}

test('로컬 파일 경로, 로드 순서와 결재 홈', () => {
  assert.ok(styles.length && scripts.length);
  const assets = [...styles, ...scripts];
  assert.equal(new Set(assets).size, assets.length);
  for (const path of assets) {
    assert.match(path, /^(css|js)\/[\w/-]+\.(css|js)$/);
    assert.ok(read(path).trim());
  }
  const run = load();
  assert.match(run('app.innerHTML'), /결재 HOME/);
  assert.match(run("$('aside').innerHTML"), /결재작성/);
  assert.equal(run('forms.length'), 31);
  assert.equal(run('forms[2].name'), '연차휴가신청서');
  assert.equal(run('forms[6].name'), '지출결의서(원화)');
  assert.equal(run('forms.every(f => !!formSummary(f))'), true);
});

test('근태 시간, 지출 합계, 결재/합의 순서', () => {
  const run = load();
  assert.equal(run("metrics({시작일:'2026-12-18', 종료일:'2026-12-18', 시작:'09:00', 종료:'18:00'}, 2).minutes"), 480);
  assert.equal(run('financeSum({공급가액:10000, 부가세:1000})'), 11000);
  run("const sample = { ...blank(), line:[1,2], agree:[2], state:'진행' }");
  assert.equal(run('current(sample)'), 1);
  assert.equal(run('action(sample)'), '승인');
  assert.equal(run('sample.step++; action(sample)'), '합의');
});

test('기존 저장 키와 문서 및 첨부파일 재로딩', () => {
  const storage = new Map();
  const run = load(storage);
  run(`
    // 문서 화면만 생략하고 실제 상신 및 승인 로직과 저장 코드를 거친다.
    go = detail = () => {};
    modal.close = () => {};
    const draft = {...blank(2), title:'예시', files:[{name:'a.txt', size:1, data:'YQ=='}]};
    saveRequest(draft, false);
    me = current(draft);
    processDoc(draft.id, '승인');
  `);
  assert.ok(storage.has('annecy.work.approval.2'));
  const reload = load(storage);
  assert.equal(reload('get(db.seq).step'), 1);
  assert.equal(reload('get(db.seq).title'), '예시');
  assert.equal(reload('get(db.seq).files[0].data'), 'YQ==');
});
