const docsLayout={
0:[],3:[],
4:['구분:출장|외근','외근일자@','시작시간%','종료시간%','출장시작@','출장종료@','행선지*','방문업체*','#동행자','업무목적!*','업무내용!*','업무결과!*','참고사항!'],
5:['#1. 인계·인수 업무사항','인계·인수할 업무사항!*','중요문제점 및 개선사항!','#2. 진행 및 미결사항','진행사항!','미결사항(계획포함)!','#3. 인계·인수 서류 및 비품품목','서류!','비품!','#인계·인수 확인','인계일자@*','인계자*','인수자*','입회자'],
8:['신청사유*','사유발생일@*','종료일@*','#피신청인','성명*','신청인과의 관계*','#신청인','부서','직급','신청인'],
9:['#1. 교육내역','과정명*','교육기관*','참가비$','교육시작@','교육종료@','교육장소','#2. 전달 교육 실시 내용','교육내용!*','일시~','장소','대상인원$','참석자 명단!','#3. 입수자료','자료명','제작처 / 출판사','저자','비고','#4. 특기사항','특기사항!'],
10:['내용:지각|조퇴|결근|미체크','사전보고 유무:보고|미보고','사전 보고 수령자','사전보고 시각~','미보고 사유!','#발생일시','발생일@*','발생시간%','사유 내용!*','증빙 자료!'],
11:['부서','직위','성명','위반내용(상세히 기술)!*','작성일@','작성자'],
12:['소속','직책','입사일자@','마지막 근무일@*','퇴직일@*','퇴직 구분*','내용!*','#퇴직 후 영업비밀 보호 안내','본인확인 여부:선택|본인작성','신청일@','신청자','회사명'],
13:['공고일@','회사명','대표이사']
}

function reportX(k){
let def={'소속':dept[me],'부서':dept[me],'직책':users[me].split(' ')[1],'직급':users[me].split(' ')[1],'직위':users[me].split(' ')[1],'성명':k===8?'':users[me].split(' ')[0],'신청人':users[me],'신청인':users[me],'작성자':users[me],'인계자':users[me],'회사명':'주식회사 아네시','대표이사':users[3].split(' ')[0],'신청자':users[me]}
return `<div class="xgrid reportGrid">${docsLayout[k].map(t=>{
if(t.startsWith('#'))return titleX(t.slice(1))+(t==='#동행자'?`<table class="wide"><thead><tr><th>NO</th><th>소속</th><th>직책</th><th>성명</th></tr></thead><tbody>${[1,2,3,4].map(i=>`<tr><td>${i}</td>${['소속','직책','성명'].map(n=>`<td>${inputX('동행자'+i+' '+n)}</td>`).join('')}</tr>`).join('')}</tbody></table>`:t.includes('영업비밀')?'<p class="wide note">제품·영업·관리·연구·제휴·사업계획 및 관련 회사의 비밀 보호에 관한 항목입니다. 체험용이며 법적 서명이 이루어지지 않습니다.</p>':'')
let [n,options]=t.split(':'),key=n.replace(/[@%~!$*]/g,''),type=t.includes('@')?'date':t.includes('%')?'time':t.includes('~')?'datetime-local':t.includes('!')?'area':t.includes('$')?'number':'text'
return rowX(key,options?radiosX(key,options.split('|')):inputX(key,type,def[key]??(type==='date'?today():''),t.includes('*')),type==='area'||!!options)
}).join('')}</div>`+(k===8?'<div class="note">증빙 첨부와 수신참조가 필요합니다. 주민등록번호 입력은 체험판에서 제외했습니다.</div>':'')}

function companions(){
let body=$('#special table.wide tbody');if(!body)return
let count=workDoc.erp.companions??4
let rows=Array.from({length:count},(_,i)=>['소속','직책','성명'].map(k=>workDoc.erp.data[`동행자${i+1} ${k}`]||''))
body.closest('table').querySelector('thead tr').insertAdjacentHTML('beforeend','<th><button id="plusGuest">＋ 추가</button></th>')
function draw(){
body.innerHTML=rows.map((a,i)=>`<tr><td>${i+1}</td>${a.map((v,j)=>`<td><input data-x="동행자${i+1} ${['소속','직책','성명'][j]}" value="${E(v)}"></td>`).join('')}<td><button>선택</button> <button>삭제</button></td></tr>`).join('')
workDoc.erp.companions=rows.length
Array.from(body.rows).forEach((tr,i)=>{
tr.querySelectorAll('input').forEach((el,j)=>el.oninput=()=>rows[i][j]=el.value)
tr.querySelector('button').onclick=()=>choose('동행자 선택',peopleOptions(),[],a=>{if(a.length)rows.splice(i,1,...a.map(p=>[dept[p],users[p].split(' ')[1],users[p].split(' ')[0]]));draw()})
tr.querySelector('button:last-child').onclick=()=>{rows.splice(i,1);dirty=true;draw()}
})
}
$('#plusGuest').onclick=()=>{rows.push(['','','']);draw();dirty=true};draw()
}
