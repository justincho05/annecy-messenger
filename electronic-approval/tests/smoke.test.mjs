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
  assert.equal(run('forms.length'), 34);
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

function attendanceSample(storage = new Map()) {
  const run = load(storage);
  run(`
    go=detail=toast=()=>{};
    modal.close=()=>{};
    let error='';
    alert=msg=>{error=msg};
    confirm=()=>true;
    const period={대상자:users[0],휴가구분:'연차',시작일:'2024-02-28',종료일:'2024-03-01',시작:'09:00',종료:'18:00'};
    const half={...period,시작일:'2024-03-04',종료일:'2024-03-04',휴가구분:'오후반차',시작:'14:00'};
    const original={...blank(2),id:++db.seq,state:'종결',round:1,step:2,line:[1,2],agree:[1],
      logs:[0,1,2].map(who=>({who,round:1,action:['상신','합의','승인'][who],at:now()})),
      title:'테스트 연차',erp:{plans:[period,half],data:half}};
    db.docs.unshift(original);
    const create=(keys=['0@2024-02-29'])=>({...attendance.request(get(original.id),keys),memo:'일정 변경'});
    const states=()=>attendance.events('기본',2).map(e=>e.status).join();
  `);
  return run;
}

test('근태 달력의 일요일 시작, 윤일, 연말과 대리신청 열람 범위', () => {
  const run = attendanceSample();
  assert.equal(run("attendanceCalendar.monthDays('2024-02')[0]"), '2024-01-28');
  assert.equal(run("attendanceCalendar.monthDays('2024-12').at(-1)"), '2025-01-04');
  assert.equal(run("attendance.events('기본',2).map(e=>e.date).join()"), '2024-02-28,2024-02-29,2024-03-01,2024-03-04');
  assert.equal(run("attendance.events('기본',2).at(-1).item"), '오후반차');
  assert.equal(run("attendance.events('기본',1)[0].item"), '외근');
  run('half.대상자=users[1]');
  assert.equal(run("attendance.events('기본',2).length"), 3);
  assert.equal(run("attendance.events('대리신청',2).length"), 1);
  assert.equal(run("attendance.events('부서',2).length"), 4);
  run('me=1;original.logs=original.logs.filter(l=>l.who!==me)');
  assert.equal(run("attendance.events('부서',2).length"), 0);
  run('original.cc=[1]');
  assert.equal(run("attendance.events('부서',2).length"), 4);
  assert.equal(run('attendanceCancel.available(original).length'), 0);
  assert.match(run('validate(create())'), /본인/);
});

test('취소 사유, 원문 회차, 선택일, 과거 최종결재자와 양식 연결 검증', () => {
  const run = attendanceSample();
  assert.match(run("validate({...create(),memo:'  '})"), /취소 사유/);
  assert.match(run('validate(create([]))'), /선택/);
  assert.match(run("validate(create(['0@2024-02-29','0@2024-02-29']))"), /선택/);
  assert.match(run("validate(create(['1@2024-02-29']))"), /선택/);
  assert.match(run('validate({...create(),line:[3]})'), /최종결재자/);
  assert.equal(run('create().agree.join()'), '1');
  assert.equal(run('create().refs[0]===original.id'), true);
  assert.equal(run("attendance.caption(create())"), '연차휴가신청서(상신취소)');
  assert.equal(run("[25,30,31].map(kind=>attendance.request({...original,kind},[]).kind).join()"), '26,32,33');
  run('const before=create(); original.round++');
  assert.match(run('validate(before)'), /원문/);
  run("original.state='진행'");
  assert.equal(run('attendance.canRequest(original)'), false);
  assert.match(run('validate(create())'), /결재완료/);
});

test('부분 취소는 마지막 승인 때만 확정되고 중복 상신과 다른 창의 덮어쓰기를 차단', () => {
  const storage = new Map();
  const run = attendanceSample(storage);
  run('const saved=JSON.stringify(original), doc=create(); saveRequest(doc,true)');
  assert.equal(run('attendanceCancel.available(get(original.id)).length'), 4);
  const second = load(storage);
  run('saveRequest(doc,false)');
  assert.equal(run('states()'), '결재완료,취소진행,결재완료,결재완료');
  run('saveRequest(create(),false)');
  assert.match(run('error'), /이미 취소/);
  assert.equal(run('attendanceCancel.available(get(original.id)).length'), 3);
  assert.equal(run("validate(create(['0@2024-02-28']))"), undefined);
  second("let warning='';alert=s=>{warning=s};saveRequest(structuredClone(get(db.seq)),false)");
  assert.match(second('warning'), /다른 창/);
  run("me=1;processDoc(doc.id,'합의')");
  assert.equal(run("get(doc.id).state"), '진행');
  run("me=2;processDoc(doc.id,'승인');me=0");
  assert.equal(run('JSON.stringify(get(original.id))===saved'), true);
  const reload = load(storage);
  assert.equal(reload("attendance.events('기본',2).map(e=>e.status).join()"), '결재완료,취소완료,결재완료,결재완료');
  assert.match(reload('attendanceCancel.summary(get(db.seq))'), /2024-02-29/);
  assert.doesNotMatch(reload('attendanceCancel.summary(get(db.seq))'), /2024-02-28|2024-03-01/);
  assert.equal(reload('attendance.isOriginal(get(db.seq))'), false);
});

test('회수 또는 반려된 취소 신청은 원래 일정을 유지하고 재상신 가능', () => {
  const run = attendanceSample();
  run("const d=create();saveRequest(d,false);processDoc(d.id,'회수')");
  assert.equal(run('get(d.id).state'), '회수');
  assert.equal(run('states()'), '결재완료,결재완료,결재완료,결재완료');
  run(`
    saveRequest(structuredClone(get(d.id)),false);
    me=1; $('#opinion').value='일정 확인 필요';processDoc(d.id,'반려');me=0;
  `);
  assert.equal(run('get(d.id).state'), '반려');
  assert.equal(run('validate(create())'), undefined);
  run("saveRequest(attendance.request(get(original.id),['1@2024-03-04'],get(d.id)),false)");
  assert.equal(run('get(d.id).round'), 3);
  assert.equal(run('states()'), '결재완료,결재완료,결재완료,취소진행');
});

test('근무일대체의 휴일근무와 대체휴무는 한 항목으로만 취소', () => {
  const run = loadWorkday();
  run(`
    go=detail=toast=modal.close=()=>{};
    Object.assign(workDoc,{state:'종결',round:1,line:[1],id:++db.seq});
    workDoc.erp.plans=[off,grant];
    db.docs.unshift(workDoc);
    const days=()=>attendance.events('기본',WORKDAY);
    const cancel=attendance.request(workDoc,[days()[1].key]);
    cancel.memo='테스트';
    saveRequest(cancel,false);
    me=1;processDoc(cancel.id,'승인');me=0;
  `);
  assert.equal(run("days().map(e=>e.status).join()"), '취소완료,취소완료,결재완료');
  assert.equal(run("attendanceCancel.available(get(workDoc.id))[0].date"), '2026-12-26');
  assert.match(run('attendanceCancel.summary(get(cancel.id))'), /2026-12-21/);
});
