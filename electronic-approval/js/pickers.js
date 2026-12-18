function choose(title,items,values,apply,multi=true,filter='',ordered=false){
let picked=[...values],roles=new Set(workDoc.agree),opts=[...new Set(items.map(t=>t.group).filter(Boolean))]
popup(`<div class="pick"><h2>${E(title)}</h2><div class="row">검색어 <input type="search" id="lookup" placeholder="이름 또는 키워드">${opts.length?`구분 <select id="scope"><option value="">전체</option>${opts.map(g=>`<option ${filter===g?'selected':''}>${E(g)}</option>`).join('')}</select>`:''}<button id="findPick">검색</button></div><div class="pickGrid"><section id="choices"></section><section id="picked"></section></div><footer class="row">${btn('취소','modal.close()')}<button class="primary" id="confirmPick">확인</button></footer></div>`)
function draw(){
let q=$('#lookup').value.toLowerCase().trim(),group=$('#scope')?.value
let rows=items.filter(x=>(!group||x.group===group)&&(x.name+' '+(x.group||'')).toLowerCase().includes(q))
$('#choices').innerHTML=(multi?'<button id="toggleResults">검색 결과 전체 선택 / 해제</button>':'')+rows.map((x,i)=>`<label><input type="${multi?'checkbox':'radio'}" name="chooseOne" ${picked.includes(x.id)?'checked':''}> ${E(x.name)} <small>${E(x.group||'')}</small></label>`).join('')+(rows.length?'':'<p>선택 가능한 항목이 없습니다.</p>')
if(multi)$('#toggleResults').onclick=()=>{let a=rows.map(x=>x.id);picked=a.every(id=>picked.includes(id))?picked.filter(id=>!a.includes(id)):[...new Set([...picked,...a])];draw()}
all('#choices input').forEach((el,i)=>el.onchange=()=>{let id=rows[i].id;picked=!multi?[id]:el.checked?[...picked,id]:picked.filter(p=>p!==id);draw()})
$('#picked').innerHTML=`<b>선택 ${picked.length}건</b>`+picked.map((p,i)=>`<div class="entry"><span class="grow">${E(items.find(x=>x.id===p)?.name??p)}</span>${ordered?`<select aria-label="결재 구분"><option>결재</option><option ${roles.has(p)?'selected':''}>합의</option></select><button ${!i?'disabled':''}>↑</button><button ${i===picked.length-1?'disabled':''}>↓</button>`:''}<button aria-label="선택 해제">×</button></div>`).join('')
all('#picked .entry').forEach((el,i)=>{let sel=el.querySelector('select');if(sel)sel.onchange=()=>sel.selectedIndex?roles.add(picked[i]):roles.delete(picked[i])
el.querySelectorAll('button').forEach(b=>b.onclick=()=>{let [id]=picked.splice(i,1);if(b.textContent!=='×')picked.splice(i+(b.textContent==='↑'?-1:1),0,id);draw()})})
}
$('#confirmPick').onclick=()=>{modal.close();apply(picked,picked.filter(id=>roles.has(id)));dirty=true}
$('#lookup').oninput=$('#findPick').onclick=draw;if($('#scope'))$('#scope').onchange=draw;draw();$('#lookup').focus()
}
const peopleOptions=()=>ids.map(id=>({id,name:users[id],group:dept[id]}))

function chipBox(key,title,box,items,values,apply){
let host=document.createElement('div');host.className='chipBox';box.after(host);box.hidden=true
function draw(){
host.innerHTML=`<button type="button" class="openPick">＋ ${title} 선택</button>`+values.map(p=>`<button class="tagPick" title="선택 해제">${E(items.find(x=>x.id===p)?.name??p)}　×</button>`).join('')
host.firstElementChild.onclick=()=>choose(title,items,values,change)
host.querySelectorAll('.tagPick').forEach((el,i)=>el.onclick=()=>change(values.filter((_,j)=>i!==j)))
}
function change(next){values=next;apply(next);dirty=true;draw()}
draw()
}
function enablePicks(d){
let staff=peopleOptions()
for(let key of ['cc','refs']){
let box=key==='cc'?$('#ccbox .checks'):$('#app .sheet .checks:not(#ccbox .checks)')
let items=Array.from(box.querySelectorAll('input'),el=>key==='cc'?staff[+el.value]:{id:+el.value,name:el.parentElement.textContent.trim(),group:forms[get(+el.value).kind].name})
chipBox(key,key==='cc'?'수신 및 참조':'참조문서',box,items,selected(key),a=>box.querySelectorAll('input').forEach(el=>el.checked=a.includes(+el.value)))
}
chipBox('exec','시행자',$('#exec'),staff,executors(d),a=>{d.execs=a;$('#exec').value=a[0]??''})
Object.assign($('#signs'),{tabIndex:0,title:'결재자 및 합의자 설정',onclick:editLine,onkeydown:e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();editLine()}}})
$('#signs').setAttribute('role','button')
$('.routepanel summary').insertAdjacentHTML('afterend',btn('조직도에서 결재선 편집','editLine()'))
wireCodes($('#app'))
}

function wireCodes(root){
let data={프로젝트:['P001 브랜드 운영','P002 신제품 개발','P003 매장 관리','P004 이전 행사'],은행:['국민은행','우리은행','신한은행','하나은행','농협은행','기업은행','카카오뱅크'],사용부서:[...new Set(dept)],거래처:['V001 예시상사','V002 예시문구','V003 예시호텔'],업무용승용차:['업무차량 1','업무차량 2'],용도:['출장비','교통비','소모품비','교육비','회의비','식대','기타'],지출항목:['여비교통비','소모품비','교육훈련비','복리후생비','광고선전비'],회계단위:['1000. 주식회사 아네시'],문서함:[...new Set(['미분류','일반문서','인사','회계',...db.docs.filter(x=>match(x,0)).map(x=>x.folder).filter(Boolean)])]}
root.querySelectorAll('[data-x],[data-code],#folder').forEach(el=>{
let key=el.dataset.code||el.dataset.x||'문서함'
if(el.dataset.wired||el.type==='radio')return
let person=['야근자','대상자','운전자','사원','인계자','인수자','사전 보고 수령자','예금주','신청자','작성자','신청인'].includes(key)
let arr=person?users:key==='품의서첨부'?[...el.options].map(x=>x.value).filter(Boolean):data[key]
if(!arr)return
el.dataset.wired=1
let wrap=document.createElement('span');wrap.className='codeWrap';el.after(wrap);wrap.append(el)
let b=document.createElement('button');wrap.append(b);b.textContent='선택';b.type='button';b.title=key+' 선택'
b.onclick=e=>{e.preventDefault();if(el.disabled)return;el.focus()
let items=arr.map((id,i)=>({id,name:id,group:person?dept[i]:key==='프로젝트'?i===3?'종료':'진행':''}))
choose((person?'사원':key==='은행'?'금융기관':key)+(key==='품의서첨부'?' 선택':'코드도움'),items,el.value?[el.value]:[],a=>{
if(!a.length&&el.tagName==='SELECT'&&![...el.options].some(x=>!x.value))return
el.value=a[0]??'';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))
},false,key==='프로젝트'?'진행':'')
}
})
}
