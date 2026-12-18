function sign(d){
let line=[d.owner,...d.line]
return `<table class="sign"><tr>${line.map((p,i)=>`<th>${i?i+'차 '+(action(d,i-1)==='합의'?'합의':'결재'):'기안'}<br>${users[p]}</th>`).join('')}</tr><tr>${line.map((p,i)=>{
let done=i===0?d.state!=='임시저장':i<=d.step,stamp=i===0?'상신':action(d,i-1),l=d.logs.findLast(l=>l.who===p&&l.round===d.round)
return `<td>${done?`<span class="stamp">${stamp}</span><br><small>${l?.at.slice(5,10)||''}</small>`:i===d.step+1&&d.state==='반려'?'<em class="반려">반려</em>':current(d)===p?'<em class="진행">대기</em>':'—'}</td>`}).join('')}</tr></table>`}
function historyView(d){return `<h3>처리 이력</h3>`+d.logs.map(l=>`<div class="entry"><div class="grow"><small>${l.at} · ${l.round||0}차 상신</small><div>${users[l.who]}　<b>${l.action}</b></div><div class="wrap">${E(l.note)}</div></div></div>`).join('')}

function paper(d,preview=false){
let f=forms[d.kind],pair=(k,v)=>`<tr><th style="width:23%">${k}</th><td>${E(v)||'—'}</td></tr>`
return `<div class="sheet"><h2>${attendance.caption(d)}</h2><header><small>${d.id?num(d):'자동 채번'}　·　${d.created}</small><em class="${d.state}">${preview?'미리보기':d.state}</em></header>
<div class="scroll">${sign(d)}</div>
<table>${pair('기안자',dept[d.owner]+' · '+users[d.owner])}${pair('수신 및 참조',d.cc.map(x=>users[x]).join(', '))}${pair('시행자',!executors(d).length?'':executors(d).map(p=>users[p]+(d.finished?.includes(p)?' ✓':'')).join(', ')+(d.due?' · 예정 '+d.due:'')+(d.executed?' · 완료 '+d.executed:''))}${pair('제목',d.title)}${d.erp||d.cancellation?'':f.date?pair('기간',[d.start,d.from,'~',d.end,d.to].join(' ')):''}${d.erp||d.cancellation?'':f.fields.map((x,i)=>pair(labelOf(x),d.fields[i])).join('')}</table>
${d.erp?printX(d):f.cost?`<table><tr><th>항목</th><th>수량</th><th>단가</th><th>금액</th></tr>${d.items.map(a=>`<tr><td>${E(a[0])}</td><td>${a[1]}</td><td>${money(a[2])}</td><td>${money(a[1]*a[2])}</td></tr>`).join('')}<tr><th colspan="3">합계</th><td>${money(total(d))} ${d.kind===14?E(d.fields[0]):'원'}</td></tr></table>`:''}
${attendanceCancel.summary(d)}
${d.body?`<div class="bodytext">${clean(d.body)}</div>`:""}<p class="wrap">${d.cancellation?'취소 사유':'비고'}　${E(d.memo)||'—'}</p><br>
<p class="sub">${[d.type,d.level,d.priority,d.keep,d.folder].map(E).join('　·　')}</p>
${d.refs.length?'<h3>참조 문서</h3>'+d.refs.map(id=>{let x=get(id);return x&&match(x,0)?preview?E(x.title):btn(E(x.title),`detail(${id})`,'light'):'열람 범위 외 문서'}).join(' '):''}
${d.files.length?'<h3>첨부파일</h3>'+d.files.map((a,i)=>preview?E(a.name):btn('↓ '+E(a.name),`saveFile(${d.id},${i})`)).join(' '):''}</div>`}

const printButton=()=>`<div class="noprint row" style="margin-bottom:12px">${btn('인쇄 / PDF 저장','window.print()')}</div>`
function switchTo(p,id){modal.close();changeActor(p);detail(id)}
function detail(id){
let d=get(id);if(!d||!match(d,0))return
let own=d.owner===me,p=current(d),act=p===me,editable=own&&['임시저장','반려','회수'].includes(d.state),exec=match(d,8)&&!d.executed&&pendingExec(d).includes(me)
let next=p??(['회수','반려'].includes(d.state)?d.owner:d.state==='종결'&&!d.executed?pendingExec(d)[0]:null)
let controls=`<div class="noprint"><header>${printButton()}<div class="row">${d.cancellation?'':btn('복사 기안',`edit(${d.kind},${id},true)`)}${attendanceCancel.available(d).length?btn('결재취소',`attendanceCancel.select(${id},()=>detail(${id}))`,'bad'):''}${editable?btn('수정 및 상신',`edit(${d.kind},${id})`,'primary'):''}${own&&d.state==='진행'&&!d.step?btn('상신 회수',`processDoc(${id},'회수')`,'bad'):''}${own&&d.state==='임시저장'?btn('임시문서 삭제',`del(${id})`,'bad'):''}</div></header>
${next!=null&&next!==me?`<div class="note"><header>다음 담당자　${users[next]} ${btn('이 역할로 전환 →',`switchTo(${next},${id})`,'light')}</header></div>`:''}
${act||exec?`<article style="margin-bottom:16px"><header><h2>${users[me]} · ${act?action(d):'시행'} 대기</h2></header><label>처리 의견<textarea id="opinion" rows="2" placeholder="반려 시 사유 필수" maxlength="1200"></textarea></label><footer>${act?btn('반려',`processDoc(${id},'반려')`,'bad'):''}${btn(act?action(d):'시행 완료',`processDoc(${id},'${act?action(d):'시행 완료'}')`,'primary')}</footer></article>`:''}</div>`
popup(controls+paper(d)+historyView(d)+(own&&d.state==='종결'?`<article class="noprint"><h3>회람 요청</h3>${checks('receivers',d.receivers||[])}<footer>${btn('회람 수신자 변경 적용',`processDoc(${id},'회람')`,'light')}</footer></article>`:'')+(match(d,7)&&!d.read?.includes(me)?btn('회람 확인',`processDoc(${id},'열람 확인')`,'primary noprint'):''))
}
