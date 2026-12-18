function validate(d){
let f=forms[d.kind]
if(!d.title)return '제목을 입력하세요.'
if(!d.line.length)return '결재자를 지정하세요.'
if(d.due&&d.exec===null)return '시행자를 선택하세요.'
if(d.cancellation)return attendance.check(d)
if(d.erp)return validateX(d)
if(!$('#body').textContent.trim())return '본문을 작성하세요.'
if(f.date&&(!d.start||!d.end||d.end<d.start))return '시작일과 종료일을 확인하세요.'
if(f.clock&&(!d.from||!d.to||d.start===d.end&&d.to<=d.from))return '시작·종료 시간을 확인하세요.'
if(d.kind===2&&d.fields[0]!=='연차'&&d.start!==d.end)return '반차는 하루만 지정하세요.'
if(d.kind===13&&d.fields[1]<d.fields[0])return '게시 기간을 확인하세요.'
if(d.due&&d.exec===null)return '시행자를 선택하세요.'
let i=f.fields.findIndex((x,i)=>!x.includes('?')&&!d.fields[i]);if(i>=0)return labelOf(f.fields[i])+' 항목을 입력하세요.'
if(f.cost&&(!d.items.length||d.items.some(([name,q,p])=>!name.trim()||!Number.isSafeInteger(q)||q<=0||!(p>0)||p>1e12)||total(d)>1e15))return '품목명, 수량, 단가를 확인하세요.'}

function stageForm(stage){
let d=workDoc,hr=!!HR[d.kind],root=$('#moduleContent'),bar=$('#app .fixed'),more=$('.approvalMore')
if(!root||busy)return
if(!bar.dataset.original)bar.dataset.original=bar.innerHTML
let start=stage===0,review=stage===1,compose=stage===2
root.dataset.stage=stage
if($('#reviewTitle'))$('#titlebox').append($('#subject'))
$('#reviewPanel')?.remove()
$('#special').hidden=!start
root.querySelector('header').hidden=!start
more.hidden=review
more.open=compose
more.querySelector('summary').hidden=compose
if(!hr){
$(compose?'#titlebox':'#xTitle').append($('#subject'))
$('#titlebox').parentElement.hidden=!compose
}
if(start)bar.innerHTML=bar.dataset.original
else{
let prev=compose&&hr?1:0
let back=prev?'신청내역으로':hr?'신청정보 수정':'지출정보 수정'
bar.innerHTML=`<h1>${review?'신청내역 확인':'결재문서 작성'}</h1><div class="row">${btn(back,`stageForm(${prev})`)}${btn('미리보기','preview()')}${btn('보관','submitDoc(true)')}${btn(review?'결재상신':d.round?'재상신':'상신','submitDoc(false)','primary')}</div>`
let panel=document.createElement('section')
panel.id='reviewPanel'
if(review){
let v=d.erp.plans.length?d.erp.plans:[d.erp.data]
let summary=d.kind===WORKDAY?workday.summary(v):`<div class="scroll"><table><thead><tr>${['구분','대상자','신청기간','시작','종료','일수','신청시간'].map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${v.map(item=>`<tr>${[item[HR[d.kind][0]],item.대상자||item.야근자,item.시작일+(item.시작일===item.종료일?'':' ~ '+item.종료일),item.시작,item.종료,metrics(item,d.kind).days+'일',d.kind===22?'—':hoursLabel(metrics(item,d.kind).minutes)].map(x=>`<td>${E(x||'—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
panel.innerHTML=`<h2>신청내역</h2>${summary}
<details><summary>세부 신청정보 보기</summary>${printX(d)}</details><h2>상신정보</h2><table><tr><th>기안자</th><td>${users[me]} · ${dept[me]}</td></tr><tr><th>제목</th><td id="reviewTitle"></td></tr><tr><th>결재라인</th><td>${d.line.map(p=>users[p]).join(' → ')} ${btn('변경','editLine()')}</td></tr></table><p class="sub">결재상신을 누르면 결재문서 작성창이 열립니다.</p>`
root.insertBefore(panel,$('#special'))
panel.querySelector('#reviewTitle').append($('#subject'))
}else{
$('.routepanel').open=false
panel.innerHTML=`<h2>${E(formTitle(d.kind))} · ${hr?'신청내역':'지출내역'}</h2>${printX(d)}`
$('#app .meta').after(panel)
}
}
if(hr&&!review)$('#titlebox').append($('#subject'))
window.scrollTo(0,0)
}

function confirmRequest(d){
let action=d.round?'재상신':'상신'
popup(`<section class="sendCheck"><h2>${action} 확인</h2><p>아래 문서를 ${action}하시겠습니까?</p><table><tr><th>제목</th><td>${E(d.title)}</td></tr><tr><th>결재 순서</th><td>${d.line.map(p=>users[p]+(d.agree.includes(p)?' (합의)':'')).join(' → ')}</td></tr><tr><th>수신 및 참조</th><td>${d.cc.map(p=>users[p]).join(', ')||'—'}</td></tr><tr><th>첨부파일</th><td>${d.files.length}개</td></tr></table><p class="sub">확인을 누르면 체험판에서 첫 결재자에게 전달됩니다.</p><footer>${btn('취소','modal.close()')}<button class="primary" id="sendNow">확인</button></footer></section>`)
$('#sendNow').onclick=()=>{
if(!modal.open||!workDoc)return
modal.close();saveRequest(d,false)
}
}

function submitDoc(draft){
if(busy)return
if(editingPlan>=0)return alert('수정 적용 또는 수정 취소를 먼저 선택하세요.')
let d=structuredClone(collect()),error=!draft&&validate(d);if(error)return alert(error)
if(!draft){
if(d.cancellation)return confirmRequest(d)
let stage=Number($('#moduleContent')?.dataset.stage||0)
if(HR[d.kind]&&stage===0)return stageForm(1)
if((HR[d.kind]||finance.includes(d.kind))&&stage!==2)return stageForm(2)
return confirmRequest(d)
}
saveRequest(d,true)}

function saveRequest(d,draft){
if(!draft&&d.cancellation){let error=attendance.check(d);if(error)return alert(error)}
d.title||='제목 없음';d.step=0;d.at=now();d.state=draft?'임시저장':'진행'
if(!draft){d.round++;d.created=d.at}
d.logs.push({who:me,at:d.at,action:draft?'임시저장':d.round>1?'재상신':'상신',round:d.round})
if(commit(s=>{d.id??=++s.seq;s.docs=[d,...s.docs.filter(x=>x.id!==d.id)]})){dirty=false;go(draft?2:1);if(!draft)detail(d.id);else toast('임시보관했습니다.')}}
