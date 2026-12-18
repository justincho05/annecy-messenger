function runCmd(cmd){$('#body').focus();document.execCommand(cmd);dirty=true}
function arrange(){
let d=workDoc,s=$('#app .sheet'),a=$('#app article'),top=$('.fixed'),meta=s.querySelector('table'),ref=$('#subject').parentElement,cc=a.querySelector('.checks'),ex=$('#exec'),due=$('#due'),routeBox=$('#route')
top.innerHTML=`<h1>전자결재</h1><div class="row">${btn('미리보기','preview()')}${btn('보관','submitDoc(true)')}${btn('☑ 상신','submitDoc(false)','primary')}${btn('×','go()')}</div>`
let sig=$('#signs')
meta.outerHTML=`<div class="face"><table class="info"><tr><th>품 의 번 호</th><td>${d.id?num(d):'기본채번'}</td></tr><tr><th>작 성 일 자</th><td>${d.created.slice(0,16)}</td></tr><tr><th>기 안 부 서</th><td>${dept[me]}</td></tr><tr><th>기　안　자</th><td>${users[me]}</td></tr></table></div>`
$('.face').append(sig)
ref.insertAdjacentHTML('beforebegin',`<table class="meta"><tr><th>수신 및 참조</th><td id="ccbox"></td></tr><tr><th>시　행　자</th><td id="execbox"></td></tr><tr><th>시 행 일 자</th><td id="datebox"></td></tr><tr><th>제　　　목</th><td id="titlebox"></td></tr></table>`)
$('#ccbox').append(cc);$('#execbox').append(ex);$('#datebox').append(due);$('#titlebox').append($('#subject'));ref.remove()
a.querySelectorAll(':scope > h3,:scope > label').forEach(x=>{if(!x.querySelector('input')||x.textContent==='시행자')x.remove()})
let panel=document.createElement('details');panel.className='routepanel';panel.innerHTML='<summary>ⓘ 결재라인 설정 ﹀</summary>';panel.append(a.querySelector('header'),routeBox);s.querySelector('h2').after(panel)
a.querySelector('.sub')?.remove()
if(!d.kind){let f=s.querySelector('.fields');f.remove();$('#body').insertAdjacentHTML('afterend','<p class="sub">품의 세부정보 · 상신 시 필수</p>');$('#body').nextElementSibling.after(f);$('#body').insertAdjacentHTML('beforebegin','<div class="intro">아래와 같이 기안서를 제출하오니 검토 후 결재하여 주시기 바랍니다.<br>－ 아　래 －</div>')}
s.querySelector('.tool').insertAdjacentHTML('beforeend',`<button onmousedown="event.preventDefault()" onclick="runCmd('redo')">다시 실행</button><button onmousedown="event.preventDefault()" onclick="runCmd('insertOrderedList')">번호 목록</button><button onmousedown="event.preventDefault()" onclick="runCmd('strikeThrough')"><s>취소선</s></button><button onmousedown="event.preventDefault()" onclick="runCmd('removeFormat')">서식 지우기</button>`)
s.querySelector('.tool').insertAdjacentHTML('beforebegin',`<div class="editmenu">${btn('보관','submitDoc(true)')}${btn('미리보기','preview()')}${btn('인쇄','preview();window.print()')}${btn('첨부파일',`$('#drop input').click()`)}${btn('도움말','help()')}</div>`)
}

function clean(s){let box=document.createElement('template');box.innerHTML=s
function safe(n){if(n.nodeType===3)return E(n.textContent);if(n.nodeType!==1)return '';let t=n.tagName.toLowerCase(),inside=[...n.childNodes].map(safe).join('');return t==='br'?'<br>':['strong','b','u','i','em','ol','ul','li','div','p','table','tbody','tr','td','h3','strike'].includes(t)?`<${t}>${inside}</${t}>`:inside}
return [...box.content.childNodes].map(safe).join('')}

function edit(kind,id,copy=false,request=null){
let old=get(id)
if(old&&!copy&&(old.owner!==me||!['반려','임시저장','회수'].includes(old.state)))return
if(!request&&old?.cancellation){
if(copy)return
return attendanceCancel.select(old.cancellation.source,()=>detail(id),0,old)
}
if(!request&&attendance.sources[kind]!=null&&(!old||copy))return attendanceCalendar.open('기본',attendance.sources[kind])
if(!leave())return
let d=request||(old?structuredClone(old):blank(kind))
if(copy)d={...blank(kind),erp:d.erp,title:'[복사] '+d.title,fields:d.fields,items:d.items,body:d.body,memo:d.memo,start:d.start,end:d.end,from:d.from,to:d.to}
if(copy)for(let row of d.erp?.costs||[])delete row.attachments
if(!request&&!old&&db.lines[me])Object.assign(d,structuredClone(db.lines[me]))
workDoc=d;dirty=false;view=-1;modal.close();chrome()
let f=forms[kind]
app.innerHTML=`<header class="fixed"><h1>결재작성</h1><div class="row">${btn('취소','go()')}${btn('미리보기','preview()')}${btn('임시보관','submitDoc(true)')}${btn(d.round?'재상신':'상신','submitDoc(false)','primary')}</div></header>
<div class="split"><div class="sheet"><h2>${f.name}</h2>
<table><tr><th>문서번호</th><td>${d.id?num(d):'자동 채번'}</td><th>작성일자</th><td>${d.created.slice(0,16)}</td></tr><tr><th>기안부서</th><td>${dept[me]}</td><th>기안자</th><td>${users[me]}</td></tr></table>
<div id="signs" class="scroll"></div>
<label>제목 *<input id="subject" maxlength="140" placeholder="문서 제목을 입력하세요" value="${E(d.title)}"></label>
<div class="fields">${f.date?['start','end',...(f.clock?['from','to']:[])].map((k,i)=>`<label>${['시작일','종료일','시작 시간','종료 시간'][i]} *<input id="${k}" type="${i<2?'date':'time'}" value="${E(d[k])}"></label>`).join(''):''}${f.fields.map((x,i)=>field(x,i,d)).join('')}</div>
${f.date?'<p class="sub" id="duration"></p>':''}
${f.cost?`<header><h3>지출 내역</h3>${btn('＋ 품목 추가','addItem()')}</header><div class="scroll"><table class="cost"><thead><tr><th>항목</th><th>수량</th><th>단가</th><th>금액</th><th></th></tr></thead><tbody id="items"></tbody></table></div><h3 id="sum"></h3>`:''}
<h3>본문 *</h3><div class="tool row">${['굵게','기울임','밑줄','목록','표 삽입','실행 취소'].map((x,i)=>`<button onmousedown="event.preventDefault()" onclick="format(${i})">${x}</button>`).join('')}</div><div id="body" class="editor" role="textbox" aria-label="본문" contenteditable="true" data-hint="상세 내용 및 요청 사항을 작성하세요.">${clean(d.body)}</div>
<label>비고<textarea id="memo" rows="2">${E(d.memo)}</textarea></label>
<h3>참조 문서</h3><div class="checks">${db.docs.filter(x=>x.id!==id&&match(x,0)&&x.state==='종결').map(x=>`<label><input name="refs" type="checkbox" value="${x.id}" ${d.refs.includes(x.id)?'checked':''}> ${num(x)} ${E(x.title)}</label>`).join('')||'참조할 종결 문서가 없습니다.'}</div>
<h3>첨부파일</h3><div class="drop" id="drop">파일을 끌어오거나 선택하세요 · 총 1MB 이내<input type="file" multiple onchange="attach(this.files);this.value=''"></div><div id="files"></div></div>
<article><header><h2>결재라인</h2>${btn('결재선 저장','remember()','plain light')}</header><p class="sub">위에서 아래로 순차 처리합니다.</p><div id="route"></div>
<h3>수신 및 참조</h3>${checks('cc',d.cc)}
<h3>시행자</h3><select style="width:100%" id="exec">${person(d.exec,-1)}</select><label>시행 예정일<input id="due" type="date" value="${E(d.due)}"></label>
<h3>문서 설정</h3><div class="fields">${[['priority','긴급도','보통','긴급'],['type','문서유형','일반문서','비공개문서'],['level','보안등급','1등급','2등급','3등급'],['keep','보존연한','영구보존','1년','3년','5년','10년']].map(([k,n,...a])=>`<label>${n}<select id="${k}">${a.map(t=>`<option ${d[k]===t?'selected':''}>${t}</option>`).join('')}</select></label>`).join('')}</div><label>문서함<input id="folder" value="${E(d.folder)}" maxlength="30"></label>
<p class="note">* 표시는 상신 시 필수입니다. 등급과 보존연한은 표시용입니다.</p>${d.logs.length?historyView(d):''}</article></div>`
arrange();route();filesView();if(f.cost){if(!d.items.length)d.items.push(['',1,0]);itemView()}
$('#body').onpaste=e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))}
$('#body').ondrop=e=>e.preventDefault()
$('#drop').ondragover=e=>e.preventDefault();$('#drop').ondrop=e=>{e.preventDefault();attach(e.dataTransfer.files)}
if(f.date)duration()
editingPlan=-1
if(d.cancellation)attendanceCancel.start(d);else specialStart(d)
startUI(d)
window.scrollTo(0,0)}

function duration(){if(!$('#end'))return;let days=($('#end').valueAsNumber-$('#start').valueAsNumber)/86400000+1
$('#duration').textContent=days>0?'달력 기준 '+(workDoc.kind===2&&$('#f0').value!=='연차'?0.5:days)+'일 · 휴일 및 실제 잔여 연차 미반영':''}
function format(i){$('#body').focus();document.execCommand(['bold','italic','underline','insertUnorderedList','insertHTML','undo'][i],false,i===4?'<table><tbody><tr><td>항목</td><td>내용</td></tr><tr><td>　</td><td>　</td></tr></tbody></table><br>':null);dirty=true}

function collect(){let d=workDoc,f=forms[d.kind];for(let k of ['start','end','from','to','memo','priority','level','type','keep','due','folder'])if($('#'+k))d[k]=$('#'+k).value.trim()
d.folder||='미분류';d.cc=selected('cc');d.refs=selected('refs');d.exec=$('#exec').value===''?null:+$('#exec').value;if(d.exec!==(d.execs?.[0]??null))d.execs=d.exec==null?[]:[d.exec];d.title=$('#subject').value.trim();d.fields=f.fields.map((_,i)=>$('#f'+i).value.trim());d.body=clean($('#body').innerHTML);return applyX(d)}
function preview(){let d=collect();popup(printButton()+paper({...d,state:'임시저장',step:0},true))}

function tableEdit(op){
let n=getSelection().anchorNode,cell=(n?.parentElement?.closest('td')||n?.closest?.('td'))
if(!cell||!$('#body').contains(cell))return toast('본문 표에서 편집할 셀을 먼저 클릭하세요.')
let row=cell.parentElement,table=row.closest('table'),i=cell.cellIndex
if(op===0){let next=table.insertRow(row.rowIndex+1);for(let x of row.cells)next.insertCell().innerHTML='<br>'}
if(op===1)table.rows.length===1?table.remove():row.remove()
if(op===2)for(let r of table.rows)r.insertCell(Math.min(i+1,r.cells.length)).innerHTML='<br>'
if(op===3){if(row.cells.length===1)table.remove();else for(let r of table.rows)r.cells[i]?.remove()}
dirty=true
}

function startUI(d){
enablePicks(d)
if(d.kind===4)companions()
$('.sheet .tool').insertAdjacentHTML('beforeend',['행 추가','행 삭제','열 추가','열 삭제'].map((s,i)=>`<button onmousedown="event.preventDefault()" onclick="tableEdit(${i})">${s}</button>`).join(''))
if(!d.cancellation&&HR[d.kind])$('#special').addEventListener('input',e=>{if(e.target.dataset.x&&d.erp.plans.length){d.erp.pending=true;planControls()}})
if($('.moduleNav')){
let nav=$('.moduleNav>div')
nav.insertAdjacentHTML('beforebegin','<input id="formFind" placeholder="양식명 검색" type="search">')
if(d.kind===WORKDAY)$('#formFind').placeholder='양식명을 입력하세요.'
$('#formFind').oninput=e=>nav.querySelectorAll('button').forEach(b=>b.hidden=!b.textContent.includes(e.target.value.trim()))
}
}
