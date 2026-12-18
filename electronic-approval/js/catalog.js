const descriptions=['그룹과 회사에서 사용하는 양식입니다.','업무 기안, 협조 요청, 품의에 사용하는 문서입니다.','업무 결과를 보고할 때 사용합니다.','연차휴가, 연장근무, 출장 등을 신청합니다.','물품 구매와 경비 처리를 위한 문서입니다.','인사 관련 신청을 위한 문서입니다.','기타 업무에 사용하는 문서입니다.','전표, 자금 계획 등 회계 관련 문서입니다.','인사발령을 신청하는 문서입니다.','별표로 지정한 양식입니다.']
function formSummary(f){
if(attendance.sources[f.id]!=null)return '근태일정에서 결재완료 원문을 선택하여 취소를 신청합니다.'
if(f.id===WORKDAY)return '휴일 근무 대체(대체휴무일, 대체휴가)신청 양식입니다.'
if(unverified.includes(f.id))return '예시 양식 · 원본 상세 화면 미확인'
if(HR[f.id])return HR[f.id][1].split('|').join(' · ')
if(finance.includes(f.id))return f.id===7?'지출계획 · 결제수단별 합계 · 자금정보':'증빙 · 공급가액 · 부가세 · 지급정보'+(f.id!==6?' · 외화금액':'')
if(docsLayout[f.id]?.length)return docsLayout[f.id].slice(0,4).map(x=>x.split(':')[0].replace(/[@!*%#$~]/g,'')).join(' · ')
return f.id===3?'다른 부서에 업무 협조를 요청하는 문서입니다.':'업무 내용을 작성해 결재를 요청합니다.'}
function catalog(){app.innerHTML=heading('결재작성',btn('근태일정','attendanceCalendar.open()'))+`<div class="catalog"><div class="catleft"><div class="row"><input id="fq" placeholder="카테고리 또는 양식명/양식설명을 입력하세요." class="grow" oninput="catalogRows()">${ib('search','검색','catalogRows()')}</div><div id="cats"></div></div><div class="catright"><h3>· 자주 사용되는 양식 <small>회사에서 자주 사용하는 결재양식입니다.</small></h3><div class="quick">${[0,3,5,4,6,2,1].map(i=>btn(fi(i)+'<span>'+forms[i].name+'</span>',`edit(${i})`)).join('')}</div><h3 id="catname"></h3><div id="forms"></div></div></div>`;catalogRows()}
function catalogRows(){
let cats=[...groups,'즐겨찾기']
$('#cats').innerHTML=[0,2,1,4,3,5,6,7,8,9].map(i=>btn(`<b>${cats[i]}</b><small>${descriptions[i]}</small>`,`formGroup=${i};$('#fq').value='';catalogRows()`,i===formGroup?'on':'')).join('')
$('#catname').innerHTML='· '+cats[formGroup]+' <small>'+descriptions[formGroup]+'</small>'
let q=$('#fq').value.trim()
$('#forms').innerHTML=[0,8,4,3,9,10,5,11,12,13,7,6,14,15,16,17,2,1,...forms.slice(18).map(f=>f.id)].map(i=>forms[i]).filter(f=>q?[f.name,groups[f.g],...f.fields].join(' ').includes(q):!formGroup||f.g===formGroup||formGroup===9&&starred(f.id,'favorites')).map(f=>`<div>${btn(ic('file')+' '+f.name,`edit(${f.id})`)}${btn(formSummary(f),`edit(${f.id})`)}${btn(starred(f.id,'favorites')?'★':'☆',`star(${f.id},'favorites')`,'star '+(starred(f.id,'favorites')?'gold':''))}</div>`).join('')||'<p>해당 양식이 없습니다.</p>'}
