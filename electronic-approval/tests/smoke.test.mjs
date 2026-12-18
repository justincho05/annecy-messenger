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
  assert.equal(run('forms.length'), 32);
  assert.equal(run('forms[30].name'), '생일휴가신청서');
  assert.equal(run('forms[31].name'), '근무일대체신청서');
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

function loadWorkday(storage) {
  const run = load(storage);
  run(`
    const base = {대상자:users[me], 근무시간코드:'6000', 시작:'08:00', 종료:'17:00', 사유:'예시 <근무>'};
    const off = {...base, 대체방식:workday.dayOff, 휴일근무일:'2026-12-19', 대체휴무일:'2026-12-21', 대체시작:'09:30', 대체종료:'18:00'};
    const grant = {...base, 대체방식:workday.credit, 휴일근무일:'2026-12-26', 대체휴가:'0.5'};
    workDoc = {...blank(WORKDAY), title:'근무일대체', erp:{data:off, plans:[], costs:[]}};
  `);
  return run;
}

test('근무일대체 두 방식의 필수값과 코드별 근무시간', () => {
  const run = loadWorkday();
  assert.match(run('hrX(WORKDAY)'), /대체휴무일 지정/);
  assert.equal(run("workday.hours('6000',off.휴일근무일).join()"), '08:00,17:00');
  assert.equal(run("workday.hours('10','2026-12-19').join()"), '09:00,18:00');
  assert.equal(run("workday.hours('10','2026-12-22').join()"), '09:30,18:30');
  assert.equal(run('hrError(off,WORKDAY)'), undefined);
  assert.equal(run('hrError(grant,WORKDAY)'), undefined);
  for (const field of ['대상자','근무시간코드','휴일근무일','대체휴무일','대체시작','대체종료','사유']) {
    assert.ok(run(`hrError({...off, ${field}:''}, WORKDAY)`), field);
  }
  assert.match(run("hrError({...off, 대체종료:'09:30'},WORKDAY)"), /종료시간/);
  assert.match(run('hrError({...off, 대체휴무일:off.휴일근무일},WORKDAY)'), /다른 날/);
  for (const quantity of ['', '0', '-1', 'Infinity', 'NaN']) {
    assert.match(run(`hrError({...grant, 대체휴가:'${quantity}'}, WORKDAY)`), /일수/);
  }
});

test('추가신청의 중복 방지, 행 수정과 선택한 방식의 값만 수집', () => {
  const run = loadWorkday();
  run(`
    let fields = [], message;
    alert = text => {message = text};
    planView = () => {};
    document.querySelectorAll = () => fields;
    function fill(values, hidden = {}) {
      fields = Object.entries({...values, ...hidden}).map(([x,value]) => ({
        dataset:{x}, value, disabled: x in hidden
      }));
    }
    fill(off, {대체휴가:'1'}); addPlan();
    fill({...grant, 휴일근무일:off.휴일근무일}); addPlan();
  `);
  assert.match(run('message'), /이미 등록/);
  assert.equal(run('workDoc.erp.plans.length'), 1);
  assert.equal(run("'대체휴가' in workDoc.erp.plans[0]"), false);
  run("fill(grant, {대체휴무일:off.대체휴무일}); addPlan(); applyX(workDoc)");
  assert.equal(run("'대체휴무일' in workDoc.erp.data"), false);
  assert.equal(run('workDoc.erp.plans.length'), 2);
  assert.equal(run('workDoc.start'), '2026-12-19');
  run("editingPlan=0; fill({...off, 사유:'변경'}); addPlan()");
  assert.equal(run('workDoc.erp.plans[0].사유'), '변경');
  assert.equal(run('validateX(workDoc)'), undefined);
  assert.ok(run('workDoc.erp.pending=true; validateX(workDoc)'));
});

test('근무일대체 임시보관, 재열기, 상신과 종결 후 출력', () => {
  const storage = new Map();
  const run = loadWorkday(storage);
  run(`
    go = detail = toast = () => {};
    workDoc.erp.plans = [off, grant];
    saveRequest(workDoc, true);
  `);
  const reload = load(storage);
  assert.equal(reload('get(db.seq).state'), '임시저장');
  reload(`
    go = detail = () => {};
    modal.close = () => {};
    const draft = structuredClone(get(db.seq));
    saveRequest(draft, false);
    for(const actor of draft.line){me=actor; processDoc(draft.id,'승인')}
  `);
  assert.equal(reload('get(db.seq).state'), '종결');
  for (const html of [reload('printX(get(db.seq))'),reload('workday.summary(get(db.seq).erp.plans)')]) {
    assert.match(html, /2026-12-21 09:30 ~ 18:00/);
    assert.match(html, /0\.5일/);
    assert.match(html, /&lt;근무&gt;/);
    assert.doesNotMatch(html, /NaN|undefined/);
  }
});
