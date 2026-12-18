const methods=['법인신용카드','전도금','기타결제수단','개인신용카드','(세금)계산서']
const financeCols=k=>k===7?['지출항목','결제방법','기타결제방법','공급가액','부가세','합계액','비고']:['용도','내용','거래처','공급가액','부가세','합계액','증빙','증빙번호']
const lineInfo=k=>['증빙일자','지급요청일','사원','은행','계좌번호','예금주','사용부서','프로젝트','업무용승용차',...([14,15].includes(k)?['환종','환율','외화금액']:[])]
const financeSum=r=>Number(r['공급가액']||0)+Number(r['부가세']||0)
function financeX(k){
let pre=k===7
return `<div class="xgrid"><div class="xrow"><b>제목</b><div id="xTitle"></div></div>${pre?rowX('사용목적',inputX('사용목적'))+rowX('용도',inputX('용도','text','',true))+rowX('지출예정일',inputX('지출예정일','date',today(),true)):rowX('회계단위',inputX('회계단위','text','1000. 주식회사 아네시',true))+rowX('회계처리일자',inputX('회계처리일자','date',today(),true))+rowX('품의서첨부',inputX('품의서첨부','text','',false,['',...db.docs.filter(d=>match(d,0)&&d.kind===7&&d.state==='종결').map(d=>num(d)+' '+d.title)]))}
${rowX('프로젝트',inputX('프로젝트'))}${rowX('첨부파일',btn('파일 선택',`$('#drop input').click()`)+` <span id="fileCount"></span>`)}
${pre?'':rowX('전표처리구분',radiosX('전표처리구분',['지출결의서별','지출내역별'],'지출내역별'))+rowX('자금집행전용',radiosX('자금집행전용',['부','여']))}</div>
<header class="xhead"><b>· ${pre?'지출계획':'지출내역'}</b><div>${pre?'':[['카드사용내역','법인카드'],['계산서내역','세금계산서'],['현금영수증','현금영수증']].map(([a,b])=>btn(a,"chooseProof('"+b+"')")).join('')}${btn('CSV 저장','exportCost()')}${btn('↑','costEdit(-1)')}${btn('↓','costEdit(1)')}${btn('복사',"costEdit('copy')")}${btn('추가','addCost()')} ${btn('삭제','deleteCost()')}</div></header>
<div id="costRows" class="scroll"></div><div id="xTotals"></div>
${pre?titleX('자금정보')+`<div class="xgrid">${['지급기한','수령인/예금주','은행','계좌번호'].map(n=>rowX(n,inputX(n,n==='지급기한'?'date':'text'))).join('')}</div>`:'<div id="lineDetail"></div>'}
<p class="sub">가상 자료만 사용하세요. 실제 은행·카드·회계 시스템과 연결되지 않습니다.</p>`}

let activeCost=0
function addCost(){let rows=workDoc.erp.costs;activeCost=rows.push({'증빙일자':today(),'사원':users[me],'사용부서':dept[me],'공급가액':0,'부가세':0})-1;costView();dirty=true}
function deleteCost(){costEdit('del')}
function costField(key,r,i){
let v=r[key]??'',choices=key==='결제방법'?methods:key==='증빙'?['법인카드','개인카드','세금계산서','계산서','현금영수증','간이영수증','기타']:key==='환종'?['USD','JPY','CNY','EUR','GBP','기타']:null
let attrs=`data-code="${key}" aria-label="${i+1}행 ${key}" onfocus="selectCost(${i})" oninput="setCost(${i},'${key}',this.value)"`,type=['증빙일자','지급요청일'].includes(key)?'date':['공급가액','부가세','환율','외화금액'].includes(key)?'number':'text'
return choices?`<select ${attrs}><option value="">선택</option>${choices.map(t=>`<option ${v===t?'selected':''}>${t}</option>`).join('')}</select>`:`<input ${attrs} type="${type}" step="any" value="${E(v)}">`}
function costView(){
let {kind:k,erp:{costs}}=workDoc
$('#costRows').innerHTML=`<table><thead><tr><th><input id="chooseCostAll" aria-label="지출 전체 선택" type="checkbox" onchange="selectRows(this,'chooseCost')"></th>${financeCols(k).map(n=>`<th>${n}</th>`).join('')}<th>검증결과</th></tr></thead><tbody>${costs.map((r,i)=>`<tr><td><input type="checkbox" name="chooseCost" value="${i}" aria-label="${i+1}행 선택" onchange="selectCost(${i});syncRows('chooseCost')"></td>${financeCols(k).map(n=>n==='합계액'?`<td id="amount${i}"></td>`:`<td>${costField(n,r,i)}</td>`).join('')}<td id="valid${i}"></td></tr>`).join('')}</tbody></table>`
selectCost(activeCost,true);wireCodes($('#costRows'));calcCost()}
function selectCost(i,force=false){
if(i===activeCost&&!force)return;activeCost=i
let d=workDoc,r=d.erp.costs[i]
all('#costRows tbody tr').forEach((tr,j)=>{tr.classList.toggle('chosen',j===i);tr.onclick=()=>selectCost(j)})
if(d.kind!==7)$('#lineDetail').innerHTML=r?titleX(`${i+1}행 상세정보`)+`<div class="xgrid">${lineInfo(d.kind).map(n=>rowX(n,costField(n,r,i))).join('')}</div><p id="convert"></p>`:''
if($('#lineDetail')){wireCodes($('#lineDetail'));rowAttachments()}calcCost()}
function setCost(i,key,value){workDoc.erp.costs[i][key]=value;dirty=true;calcCost()}
function costOK(k,r){return (k===7?r['지출항목']?.trim()&&r['결제방법']:r['용도']?.trim()&&r['내용']?.trim()&&r['거래처']?.trim()&&r['증빙']&&r['증빙일자']&&r['지급요청일']&&r['사원']?.trim()&&r['사용부서']?.trim())&&+r['공급가액']>0&&+r['부가세']>=0&&Number.isFinite(financeSum(r))}
function calcCost(){
let d=workDoc,rows=d.erp.costs,r=rows[activeCost]
rows.forEach((r,i)=>{$('#amount'+i).textContent=money(financeSum(r));$('#valid'+i).textContent=costOK(d.kind,r)?'적합':'미입력'})
$('#xTotals').innerHTML=(d.kind===7?methods:['공급가액','부가세']).map(n=>`<span>${n}　${money(rows.reduce((s,r)=>s+(d.kind===7?r['결제방법']===n?financeSum(r):0:+r[n]),0))}</span>`).join('')+`<b>전체합계　${money(rows.reduce((s,r)=>s+financeSum(r),0))} 원</b>`
if($('#convert')&&r)$('#convert').textContent=r['환율']&&r['외화금액']?'환산 참고액　'+money(+r['환율']*+r['외화금액'])+' 원 · 공급가액은 직접 입력하세요.':''}

function addItem(){workDoc.items.push(['',1,0]);dirty=true;itemView()}
function itemView(){$('#items').innerHTML=workDoc.items.map((a,i)=>`<tr>${a.map((v,j)=>`<td><input aria-label="${['품목','수량','단가'][j]}" type="${j?'number':'text'}" value="${E(v)}" oninput="workDoc.items[${i}][${j}]=${j?'+':''}this.value;sum()"></td>`).join('')}<td id="cost${i}"></td><td>${btn('×',`workDoc.items.splice(${i},1);dirty=true;itemView()`,'plain')}</td></tr>`).join('');sum()}
const total=d=>d.items.reduce((n,a)=>n+a[1]*a[2],0)
function sum(){workDoc.items.forEach((a,i)=>$('#cost'+i).textContent=money(a[1]*a[2]));$('#sum').textContent='합계 '+money(total(workDoc))+(workDoc.kind===14?' '+$('#f0').value:' 원');$('#f0').onchange=sum}

function costEdit(action){
let rows=workDoc.erp.costs,a=selected('chooseCost')
if(!rows.length)return alert('먼저 행을 추가하세요.')
if(!a.length)a=[activeCost]
if(action==='del'){
workDoc.erp.costs=rows.filter((_,i)=>!a.includes(i));activeCost=Math.max(0,Math.min(a[0],workDoc.erp.costs.length-1))
}else if(action==='copy'){
let copies=a.map(i=>structuredClone(rows[i]));activeCost=rows.length;rows.push(...copies);a=copies.map((_,i)=>activeCost+i)
}else{
if(a.some(i=>!rows[i+action]))return toast('더 이상 이동할 수 없습니다.')
for(let i of action===1?[...a].reverse():a)[rows[i],rows[i+action]]=[rows[i+action],rows[i]]
a=a.map(i=>i+action);activeCost=a[0]
}
dirty=true;costView()
if(action!=='del'){for(let i of a)all('[name="chooseCost"]')[i].checked=true;syncRows('chooseCost')}
}

function chooseProof(t){
let rows=workDoc.erp.costs
let records=rows.filter(r=>r.증빙===t&&r.증빙번호).map(r=>({...r}))
let source=db.docs.filter(d=>d.owner===me&&d.id!==workDoc.id&&finance.includes(d.kind)).flatMap(d=>d.erp?.costs||[]).filter(r=>r.증빙===t)
let choices=[...records,...source].map((r,id)=>({id,name:`${r.증빙일자} · ${r.거래처||''} · ${money(financeSum(r))}원 · ${r.증빙번호||''}`,group:'내 문서'}))
choose(t+' 내역 · 로컬 문서에서 복사',choices,[],a=>{
if(!a.length)return
activeCost=rows.length;rows.push(...a.map(i=>({...structuredClone([...records,...source][i]),attachments:[]})));costView()
})
}
function exportCost(){
let keys=[...financeCols(workDoc.kind),...(workDoc.kind===7?[]:lineInfo(workDoc.kind))]
let lines=[keys,...workDoc.erp.costs.map(r=>keys.map(k=>k==='합계액'?financeSum(r):r[k]??''))]
download(new Blob(['\ufeff'+lines.map(a=>a.map(v=>'"'+String(v).replace(/^\s*[+=@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv'}),'지출내역.csv')
}
