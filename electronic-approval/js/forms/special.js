function updateX(e){
let k=workDoc.kind
if(k===WORKDAY)return workday.update()
let v=dataX()
if(k===4){let out=v['구분']==='외근';for(let x of ['외근일자','시작시간','종료시간'])showX(x,out);for(let x of ['출장시작','출장종료'])showX(x,!out)}
if(k===10){let yes=v['사전보고 유무']==='보고';showX('사전 보고 수령자',yes);showX('사전보고 시각',yes);showX('미보고 사유',!yes);showX('발생시간',['지각','조퇴'].includes(v['내용']))}
if(!HR[k])return
let mode=v[HR[k][0]],half=mode?.includes('반차'),a=X('시작'),b=X('종료'),end=X('종료일')
if(half)end.value=v['시작일'];end.readOnly=!!half
if(a){
let preset=half?(mode.includes('오전')?['09:00','13:00']:['14:00','18:00']):k===25?({'8시출근':['08:00','17:00'],'10시출근':['10:00','19:00'],'12시 30분 출근':['12:30','21:30']})[mode]:null
if(preset&&(k!==2||e?.target.dataset.x==='휴가구분'))[a.value,b.value]=preset
else if(e?.target.dataset.x===HR[k][0]&&[1,2].includes(k)){a.value='09:00';b.value='18:00'}
a.readOnly=b.readOnly=(k!==2&&!!preset)||mode==='종일외근'
if(k===19){let custom=v['작성기준']==='신청시간';X('신청 분').hidden=!custom;X('신청 분').disabled=!custom;showX('시작',!custom)}
}
let m=metrics(dataX(),k)
if($('#daysX'))$('#daysX').textContent=m.days+'일'
if($('#hoursX'))$('#hoursX').textContent=k===2&&(!a.value||!b.value||a.value>=b.value)?'시간을 확인하세요':hoursLabel(m.minutes)}

function specialStart(d){
let k=d.kind,hr=HR[k],cost=finance.includes(k)
if(!hr&&!cost&&!docsLayout[k]){if(unverified.includes(k))$('.face').insertAdjacentHTML('afterend','<p class="note">예시 양식 · 원본 상세 화면을 확인하지 못했습니다.</p>');return}
let isNew=!d.erp
d.erp??={data:{},plans:[],costs:[]}
if(isNew){
let v=d.erp.data
if(hr&&k!==WORKDAY){v['시작일']=d.start||today();v['종료일']=d.end||today();v['시작']=d.from||'09:00';v['종료']=d.to||'18:00';if(trip(k))v['방문처']=d.fields[0]||'';if(k===2&&d.fields[0])v['휴가구분']=d.fields[0].replace(' 반차','반차');v[trip(k)?'업무내용':'비고(사유)']=$('#body').textContent.trim()}
if(cost){d.erp.costs=d.items.filter(a=>a[0]||a[2]).map(a=>({'지출항목':a[0],'내용':a[0],'공급가액':a[1]*a[2],'부가세':0,'증빙일자':today(),'사원':users[me],'사용부서':dept[me]}))}
if(k===4){v['방문업체']=d.fields[0]||'';v['업무결과']=d.fields[1]||'';v['출장시작']=d.start||today();v['출장종료']=d.end||today()}
if(k===9){v['과정명']=d.fields[0]||'';v['교육기관']=d.fields[1]||''}
if(k===10){v['내용']=d.fields[0]||'지각';v['발생일']=d.fields[1]||today()}
if(requiresCC.includes(k)&&!d.id&&!d.cc.length){let el=$('#ccbox input');if(el)el.checked=true}
}
let s=$('#app .sheet'),block=document.createElement('div');block.id='special'
if(hr||cost){
document.body.classList.remove('writing');document.body.classList.add('moduleWrite')
let title=hr?k===24||k===25||k===WORKDAY?'근무변경신청서':'근태신청서':k===7?'품의서작성':'지출결의서작성'
$('.blue strong').textContent='임직원업무관리';$('.module').textContent='◩　'+title
let links=k===WORKDAY?[24,25,WORKDAY]:hr?[2,1,18,19,20,21,22,23,30,24,25,WORKDAY]:[7,6,14,15]
let top=$('#app .fixed');top.innerHTML=`<h1>${title}</h1><div class="row">${btn('문서목록','go(12)')}${btn('미리보기','preview()')}${btn('보관','submitDoc(true)')}${btn(hr?'신청완료':'결재상신','submitDoc(false)','primary')}</div>`
let wrap=document.createElement('div');wrap.className='workarea'
wrap.innerHTML=`<div class="moduleNav"><h3>· ${hr?'근태신청서 양식 선택':'양식목록'}</h3><div>${links.map(i=>btn(`${fi(i)}　${formTitle(i)}`,`edit(${i})`,k===i?'on':'')).join('')}</div></div><div id="moduleContent"><header class="xhead"><b>· ${hr?'신청정보':k===7?'품의정보':'지출정보'}　${formTitle(k)}</b><small>${users[me]} / ${dept[me]} · 체험판</small></header></div>`
top.after(wrap)
if(hr){let own=db.docs.filter(x=>x.owner===me&&x.kind===k&&!x.cancellation);wrap.insertAdjacentHTML('beforebegin',`<div class="hrHero"><div><b>${today().slice(0,4)}년　${dept[me]}</b><h2>${users[me]} 근태신청현황</h2></div>${['진행','종결','반려'].map(n=>`<div>${n} 문서<strong>${own.filter(x=>x.state===n).length}건</strong></div>`).join('')}<div class="grow"></div>${fi(k)}</div>`)}
if(k===WORKDAY)workday.setup(wrap,top)
else if(hr){
$('.moduleNav>div').insertAdjacentHTML('afterbegin',btn(ic('date',27)+'　근태일정','attendanceCalendar.open()'))
top.querySelector('.row').insertAdjacentHTML('afterbegin',btn('부서 근태일정',"attendanceCalendar.open('부서')"))
}
$('#moduleContent').append(block)
block.innerHTML=hr?hrX(k):financeX(k)
if(cost){$('#xTitle').append($('#subject'));activeCost=0;if(!d.erp.costs.length&&isNew){addCost();dirty=false}else costView()}
if(hr){planView();$('#subject').value||=formTitle(k)+' · '+users[me]}
let more=document.createElement('details');more.className='approvalMore';more.innerHTML='<summary>결재선 · 참조 · 문서 설정 및 파일 첨부</summary>'
block.after(more);more.append($('#app .split'));$('.routepanel').open=true
let attachArea=document.createElement('div');attachArea.id='attachArea';block.after(attachArea);attachArea.append($('#drop'),$('#files'))
}
else{
$('.meta').after(block);block.innerHTML=reportX(k)
if(k===3)block.innerHTML='<div class="intro">아래와 같이 업무 협조를 요청합니다.<br>－ 아　래 －</div>'
if(requiresCC.includes(k))$('#ccbox').previousElementSibling.textContent='수신참조 *'
}
for(let el of s.querySelectorAll(':scope > .fields,:scope > #duration,:scope > .cost,:scope > #sum,:scope > header'))el.hidden=true
if(cost){let t=s.querySelector('.cost');if(t)t.parentElement.hidden=true}
if(hr||cost){if(cost)$('#titlebox').parentElement.hidden=true;for(let el of s.querySelectorAll(':scope > h2,:scope > h3,:scope > .editor,:scope > .editmenu,:scope > .tool'))el.hidden=true}
if(k===0)s.querySelector('p.sub')?.remove()
if(k===4||k===5||k>=8&&k<=12)$('#body').dataset.hint='추가 사항 (선택)'
block.addEventListener('input',updateX);updateX()
if(hr||cost){let menu=$('.moduleNav>div'),item=menu.querySelector('.on');if(menu.scrollWidth>menu.clientWidth)menu.scrollLeft=item.offsetLeft-menu.offsetLeft-10}
}

function applyX(d){
if(!d.erp)return d
d.erp.data=dataX()
if(d.kind===4&&d.erp.data['구분']==='외근'){let a=d.erp.data['시작시간'],b=d.erp.data['종료시간'];if(a&&b&&b>a)d.erp.data['소요시간']=hoursLabel((Date.parse('2000-01-01T'+b+'Z')-Date.parse('2000-01-01T'+a+'Z'))/60000)}
if(HR[d.kind]){
if(!d.id||!d.body||d.erp.data['업무내용']||d.erp.data['비고(사유)'])d.body='';let v=d.erp.plans[0]||d.erp.data
d.start=v['휴일근무일']||v['시작일'];d.end=v['휴일근무일']||v['종료일'];d.from=v['시작'];d.to=v['종료']
d.title||=formTitle(d.kind)+' · '+users[me]
}
if(finance.includes(d.kind))d.items=[]
return d}

function validateX(d){
let {kind:k,erp:x}=d,v=x.data
if(!d.line.length)return '결재자를 지정하세요.'
if(requiresCC.includes(k)&&!d.cc.length)return '수신참조를 지정하세요.'
if(k===8&&!d.files.length)return '증빙 파일을 첨부하세요.'
if(HR[k]){if(editingPlan>=0||x.pending||x.removed)return '입력한 일정을 등록하거나 수정 적용 후 신청하세요.';for(let a of x.plans.length?x.plans:[v]){let err=hrError(a,k);if(err)return err}return}
for(let field of all('#special [required]'))if(!field.disabled&&!field.value.trim()){field.focus();return field.dataset.x+' 항목을 입력하세요.'}
if(finance.includes(k)){
if(!x.costs.length||x.costs.some(r=>!costOK(k,r)))return k===7?'지출항목, 결제방법과 공급가액을 확인하세요.':'지출 행의 용도, 내용, 거래처, 공급가액, 증빙, 지급요청일과 사원·부서를 확인하세요.'
return}
if([0,3,13].includes(k)&&!$('#body').textContent.trim())return '본문을 작성하세요.'
if(k===4&&v['구분']==='외근'&&(!v['시작시간']||!v['종료시간']||v['시작시간']>=v['종료시간']))return '소요시간을 확인하세요.'
if(k===12&&v['본인확인 여부']!=='본인작성')return '본인확인 여부를 선택하세요.'
if(k===10&&v['사전보고 유무']==='미보고'&&!v['미보고 사유'])return '미보고 사유를 입력하세요.'
for(let [a,b] of [['출장시작','출장종료'],['사유발생일','종료일'],['교육시작','교육종료'],['입사일자','마지막 근무일'],['마지막 근무일','퇴직일']])if(v[a]&&v[b]&&v[a]>v[b])return a+' 및 '+b+' 날짜를 확인하세요.'}

function printX(d){
let k=d.kind,{data,plans,costs}=d.erp
let pairs=v=>`<table class="printX">${Object.entries(v).filter(([,value])=>value!==''&&value!=null).map(([a,b])=>`<tr><th>${E(a)}</th><td class="wrap">${E(b)}</td></tr>`).join('')}</table>`
if(HR[k]&&d.erp.removed)return '<p>등록된 일정이 없습니다.</p>'
if(k===WORKDAY)return (plans.length?plans:[data]).map((v,i)=>workday.print(v,i,pairs)).join('')
if(HR[k])return (plans.length?plans:[data]).map((v,i)=>`<h3>${i+1}. ${E(v[HR[k][0]])}　${metrics(v,k).days}일 ${k===22?'':hoursLabel(metrics(v,k).minutes)}</h3>`+pairs(v)).join('')
if(finance.includes(k))return pairs(data)+costs.map((r,i)=>`<h3>${i+1}. ${money(financeSum(r))} 원</h3>`+pairs(Object.fromEntries([...financeCols(k),...(k===7?[]:lineInfo(k))].map(n=>[n,r[n]])))+(r.attachments?.length?pairs({'첨부파일':r.attachments.map(j=>d.files[j]?.name).join(', ')}):'')).join('')+`<h3>전체합계　${money(costs.reduce((n,r)=>n+financeSum(r),0))} 원</h3>`
return pairs(data)}
