const HR={
[WORKDAY]:['대체방식','대체휴무일 지정|대체휴가 부여','휴일근무일'],
1:['외근구분','종일외근|외근후출근|출근후외근','외근기간'],
2:['휴가구분','연차|오전반차|오후반차|해외지사 연차|해외지사 오전반차|해외지사 오후반차','휴가기간'],
18:['출장구분','해외출장','출장기간'],
19:['근무구분','연장근무|휴일근무','연장근무시작일'],
20:['휴가구분','경조휴가','휴가기간'],
21:['휴가구분','예비군(민방위)|무급휴가','휴가기간'],
22:['휴가구분','출산휴가|육아휴직|배우자출산휴가','휴가기간'],
23:['휴직구분','병가(업무상)|병가(업무외)|군휴직|휴직|연수휴직','휴가기간'],
24:['단축근무 구분','임산부단축근무|육아기단축근무','단축근무기간'],
25:['근태구분','8시출근|10시출근|12시 30분 출근','신청기간'],
30:['근태구분','생일휴가','신청기간']}

function hrX(k){
if(k===WORKDAY)return workday.form()
let [label,opts,period]=HR[k],travel=trip(k),over=k===19,day=k===1?'외근일수':k===18?'출장일수':'신청일수'
let x=(key,req=false)=>rowX(key,inputX(key,'text','',req)),transport=rowX('교통수단',inputX('교통수단','text','',true,['','대중교통','자가용','회사차량','택시','철도','항공','기타'])),people=rowX(over?'야근자':'대상자',inputX(over?'야근자':'대상자','text',users[me],true,users),!over)
return `<div class="xgrid">${over?rowX('신청구분',radiosX('신청구분',['수당근무 신청','보상근무 신청']),true):''}${rowX(label,radiosX(label,opts.split('|')),true)}
${over?rowX('작성기준',radiosX('작성기준',['태깅시간','시작/종료시간','신청시간'],'시작/종료시간'))+people:''}
${rowX(period,inputX('시작일','date',today(),true)+' ~ '+inputX('종료일','date',today(),true))}${over?'':rowX(day,'<output id="daysX"></output>')}
${k===22?'':rowX(k===24?'출퇴근시간':'시작/종료시간',inputX('시작','time','09:00',true)+' ~ '+inputX('종료','time','18:00',true))}
${k===1?transport:k===18?'<div></div>':k===22?'':rowX(k===24?'근무시간(일)':k===25?'신청시간(일)':'신청시간','<output id="hoursX"></output>'+(k===2?btn('시간 설정','leaveClock()','clockBtn'):'')+(over?inputX('신청 분','number',60):''))}
${k===1?x('방문처',true)+'<div></div>':''}${over?'':people}
${k===18?transport+x('운전자')+x('출발지')+x('도착지')+x('경유지')+rowX('왕복 출장거리',inputX('왕복 출장거리','number')+' km')+x('방문처',true)+x('출장목적',true):''}
${rowX(travel?'업무내용':'비고(사유)',inputX(travel?'업무내용':'비고(사유)','text','',k!==2),true)}</div>
<header class="xhead"><b>${travel?'일별 업무계획':'추가 신청 내역'}</b><div>${btn(travel?'일정등록':'추가신청','addPlan()')} ${btn('선택 삭제','removePlan()')}</div></header><div id="plans"></div>
<p class="sub">${travel?'일정등록으로 기간별 업무를 추가하세요.':'기간을 추가하려면 추가신청을 누르세요.'} 등록된 행이 있으면 표의 내역으로 신청합니다. 시간과 일수는 체험판 기준입니다.</p>`}

function leaveClock(){
let opt=(n,val)=>Array.from({length:n},(_,i)=>{let t=String(i).padStart(2,'0');return '<option '+(t===val?'selected':'')+'>'+t+'</option>'}).join('')
let html=['시작','종료'].map(k=>{
let [h,m]=(X(k).value||(k==='시작'?'09:00':'18:00')).split(':')
return '<section><b>'+k+' 시간</b><select aria-label="'+k+' 시">'+opt(24,h)+'</select>시<select aria-label="'+k+' 분">'+opt(60,m)+'</select>분</section>'
}).join('')
popup('<div class="clockForm"><h2>연차휴가 시간 설정</h2>'+html+'<p id="clockResult" aria-live="polite"></p><footer>'+btn('취소','modal.close()')+'<button id="applyClock" class="primary">적용</button></footer></div>')
let range=()=>all('.clockForm section').map(row=>Array.from(row.querySelectorAll('select'),s=>s.value).join(':'))
function refresh(){
let [시작,종료]=range(),v={...dataX(),시작,종료}
$('#applyClock').disabled=시작>=종료
$('#clockResult').textContent=시작>=종료?'종료 시간을 시작 시간보다 늦게 설정하세요.':'신청시간　'+hoursLabel(metrics(v,2).minutes)+(시작<='12:00'&&종료>='14:00'?' · 하루 1시간 휴게 제외':'')
}
$('.clockForm').onchange=refresh;refresh()
$('#applyClock').onclick=()=>{
let [a,b]=range();if(a>=b)return
modal.close();X('시작').value=a;X('종료').value=b;X('종료').dispatchEvent(new Event('input',{bubbles:true}))
}
}

function hoursLabel(m){return Math.floor(m/60)+'시간 '+String(m%60).padStart(2,'0')+'분'}
function metrics(v,k){
let count=Math.max(0,(Date.parse(v['종료일'])-Date.parse(v['시작일']))/86400000+1)||0
let minute=t=>t?Number(t.slice(0,2))*60+Number(t.slice(3)):0,start=minute(v['시작']),end=minute(v['종료'])
let daily=v['신청 분']?Number(v['신청 분']):Math.max(0,end-start-(start<=720&&end>=840?60:0))
return {days:v['휴가구분']?.includes('반차')?.5:count,minutes:daily*([24,25].includes(k)?1:count)}}
function hrError(v,k){
if(k===WORKDAY)return workday.error(v)
let m=metrics(v,k)
if(!v['시작일']||!v['종료일']||!m.days||m.days>366)return '신청 기간은 1~366일 범위로 확인해 주세요.'
if(k===2&&(!v.시작||!v.종료||v.시작>=v.종료))return '시작 시간과 종료 시간을 순서대로 입력하세요.'
if(k!==22&&!(m.minutes>0))return '시작과 종료 시간 또는 신청 시간을 확인하세요.'
if(v['신청 분']&&(!Number.isInteger(+v['신청 분'])||+v['신청 분']>1440))return '신청 시간은 분 단위로 입력하세요.'
if(k!==2&&!v[trip(k)?'업무내용':'비고(사유)'])return '업무내용 또는 사유를 입력하세요.'
if(trip(k)&&(!v['교통수단']||!v['방문처']||k===18&&!v['출장목적']))return '교통수단과 방문처, 출장인 경우 출장목적을 입력하세요.'}

function addPlan(){
let d=workDoc,k=d.kind,v=dataX(),err=hrError(v,k);if(err)return alert(err)
let plans=d.erp.plans,extra=[v]
if(trip(k))extra=Array.from({length:metrics(v,k).days},(_,i)=>{let day=new Date(Date.parse(v['시작일'])+i*86400000).toISOString().slice(0,10);return {...v,시작일:day,종료일:day}})
if(extra.some(x=>plans.some((y,i)=>i!==editingPlan&&(k===WORKDAY?workday.duplicate(x,y):JSON.stringify(x)===JSON.stringify(y)))))return alert('이미 등록한 일정입니다.')
if(editingPlan>=0)plans.splice(editingPlan,1,...extra);else plans.push(...extra);editingPlan=-1;d.erp.pending=d.erp.removed=false;dirty=true;planView()}
function removePlan(){let a=selected('plan');if(!a.length)return toast('삭제할 내역을 선택하세요.');if(editingPlan>=0)cancelPlan();workDoc.erp.plans=workDoc.erp.plans.filter((_,i)=>!a.includes(i));workDoc.erp.removed=!workDoc.erp.plans.length;workDoc.erp.pending=false;dirty=true;planView()}
function planView(){let d=workDoc,k=d.kind
planControls()
if(k===WORKDAY){$('#plans').innerHTML=workday.plans(d.erp);return}
$('#plans').innerHTML=`<div class="scroll"><table><tr><th><input id="planAll" type="checkbox" aria-label="일정 전체 선택" onchange="selectRows(this,'plan')"></th><th>편집</th><th>${HR[k][0]}</th><th>일자</th><th>요일</th><th>시작시간</th><th>종료시간</th><th>시간</th>${trip(k)?'<th>교통수단</th><th>방문처</th>':''}<th>${trip(k)?'업무내용':'비고(사유)'}</th></tr>${d.erp.plans.map((v,i)=>`<tr><td><input type="checkbox" name="plan" onchange="syncRows('plan')" value="${i}"></td><td><button onclick="changePlan(${i})">수정</button></td>${[v[HR[k][0]],v['시작일']+(v['시작일']===v['종료일']?'':' ~ '+v['종료일']),'일월화수목금토'[new Date(v['시작일']).getUTCDay()],v['시작'],v['종료'],k===22?'—':hoursLabel(metrics(v,k).minutes),...(trip(k)?[v['교통수단'],v['방문처']]:[]),v['업무내용']||v['비고(사유)']].map(s=>`<td>${E(s)}</td>`).join('')}</tr>`).join('')}</table></div>`+(d.erp.plans.length?'':'<p class="empty">등록된 내역이 없습니다.</p>')}

let editingPlan=-1,priorPlan
function loadPlan(v){
if(workDoc.kind===WORKDAY)v={대체휴무일:'',대체시작:'09:00',대체종료:'18:00',대체휴가:'1',...v}
for(let el of all('#special [data-x]')){let val=v[el.dataset.x];if(el.type==='radio')el.checked=val===el.value;else if(val!=null)el.value=val}
updateX()
}
function changePlan(i){
if(editingPlan<0)priorPlan={data:dataX(),pending:workDoc.erp.pending}
editingPlan=i;loadPlan(workDoc.erp.plans[i]);planView();$('#special').scrollIntoView?.({block:'center'})
}
function cancelPlan(){editingPlan=-1;loadPlan(priorPlan.data);workDoc.erp.pending=priorPlan.pending;planView()}
function planControls(){
let b=$('#special button[onclick="addPlan()"]')
b.textContent=editingPlan<0?trip(workDoc.kind)?'일정등록':'추가신청':(editingPlan+1)+'행 수정 적용'
$('#cancelPlan')?.remove();$('#resetChanges')?.remove()
if(editingPlan<0&&workDoc.erp.pending&&workDoc.erp.plans.length)b.insertAdjacentHTML('afterend','<button id="resetChanges" onclick="loadPlan(workDoc.erp.plans.at(-1));workDoc.erp.pending=false;planControls()">입력 변경 취소</button>')
if(editingPlan>=0)b.insertAdjacentHTML('afterend','<button id="cancelPlan" onclick="cancelPlan()">수정 취소</button>')
}
