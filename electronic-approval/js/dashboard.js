let htab=0

function dashboard(){
let docs=db.docs.filter(d=>match(d,0)).sort((a,b)=>b.at.localeCompare(a.at)),recent=docs.filter(d=>match(d,1)&&Date.now()-new Date(d.created.replace(' ','T'))<30*86400000),closed=recent.filter(x=>x.state==='종결')
let freq=forms.map(f=>[f.name,recent.filter(d=>d.kind===f.id).length]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]),legend=freq.slice(0,3)
if(freq.length>3)legend.push(['기타',freq.slice(3).reduce((n,x)=>n+x[1],0)])
let colors=['#49a9ef','#ff888a','#f5c62f','#1dc59f'],sum=0,gradient=legend.map(([,n],i)=>`${colors[i]} ${sum}% ${sum+=n/recent.length*100}%`).join(',')
let rec=[...new Set([...(db.favorites[me]||[]),4,6,14,1,0,10,2,3])].slice(0,8)
app.innerHTML=heading('결재 HOME',ib('star','중요문서함','go(11)'))+`<div class="dash"><div><section class="reco"><header><b>${ic('file')} 추천양식</b>${btn('더보기 〉','go(12)','plain')}</header><div>${rec.map(i=>`<button onclick="edit(${i})" title="${forms[i].name}">${fi(i)}<span>${forms[i].name}</span></button>`).join('')}</div></section>
<section class="widget"><header><h3>결재문서</h3><div id="htabs"></div><div class="grow"></div>${btn('더보기 〉','go(16)','plain')}</header><div id="hdocs"></div></section></div>
<div><section class="widget"><header><b><span style="color:#168def">${users[me].split(' ')[0]}</span> 님의 결재 현황</b><small>(최근 한 달 기준)</small></header><p class="sub">자주 쓰는 양식 현황</p><div class="ring" style="background:conic-gradient(${gradient||'#e7edf5'})"><div><b>${freq.length}<small>개</small></b>사용중</div></div><div class="legend">${legend.map(([n,c],i)=>`<div><i style="background:${colors[i]}"></i><span title="${n}">${n}</span><small>${c}건</small></div>`).join('')}</div><div class="stats"><div>최근평균<br>결재소요일<b>${closed.length?Math.round(closed.reduce((n,d)=>n+(Date.parse((d.logs.findLast(l=>l.action==='승인'||l.action==='합의')?.at||d.at).replace(' ','T'))-Date.parse(d.created.replace(' ','T')))/86400000,0)/closed.length):0}일</b></div>${btn('상신<br>문서<b>'+recent.length+'건</b>','go(1)')}${btn('미결<br>문서<b>'+count(3)+'건</b>','go(3)')}</div></section>
<section class="widget timeline"><header><b>결재 타임라인</b></header>${docs.slice(0,7).map(d=>`<button onclick="detail(${d.id})"><small>${fmt(d.at)}</small><br>${ic('check')} [${d.logs.at(-1).action}] ${E(d.title)}</button>`).join('')}</section></div></div>`;homeTab(0)}
function homeTab(i){
$('#htabs').innerHTML=['전체','진행','종결','미결','반려'].map((n,j)=>btn(n,`homeTab(${j})`,j===i?'active':'')).join('')
$('#hdocs').innerHTML=db.docs.filter(d=>match(d,0)&&(i===0||i===3&&match(d,3)||d.state===['','진행','종결','','반려'][i])).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,10).map(d=>`<button class="hrow" onclick="detail(${d.id})"><div><div>${E(d.title)}</div><small><span style="color:#efbd14">◉</span> ${users[d.owner]}　│　${d.created.slice(0,10)}</small></div><div>${status(d)}<br><small>${d.at.slice(0,10)}</small></div>${ic('user')}</button>`).join('')||'<p class="empty">조회할 문서가 없습니다.</p>'}
