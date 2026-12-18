function gridSign(d){
let line=[d.owner,...d.line],cols=Math.max(4,line.length-d.agree.length,d.agree.length)
return '<table class="seal">'+[false,true].map(agree=>{
let ps=line.filter(p=>d.agree.includes(p)===agree)
while(ps.length<cols)ps.push(null)
return `<tr><th rowspan="2">${agree?'합의':'결재'}</th>${ps.map(p=>`<td>${p==null?'':users[p].split(' ')[1]}</td>`).join('')}</tr><tr>${ps.map(p=>`<td>${p==null?'':`<span>${line.indexOf(p)+1}</span>${users[p].split(' ')[0]}`}</td>`).join('')}</tr>`}).join('')+'</table>'}

function route(){
let d=workDoc
$('#signs').innerHTML=gridSign({...d,step:0,state:'임시저장'})
$('#route').innerHTML=d.line.map((p,i)=>`<div class="entry"><div class="grow"><b>${i+1}. ${users[p]}</b><br><small>${dept[p]}</small></div><select aria-label="구분" onchange="agreeAt(${p},this.value)"><option>결재</option><option ${d.agree.includes(p)?'selected':''}>합의</option></select>${i?btn('↑',`move(${i})`,'plain'):''}${i<d.line.length-1?btn('↓',`move(${i+1})`,'plain'):''}${btn('×',`removeAt(${i})`,'plain')}</div>`).join('')+`<select aria-label="결재자 추가" style="width:100%" onchange="if(this.value!==''){workDoc.line.push(+this.value);dirty=true;route()}"><option value="">＋ 결재자 추가</option>${ids.filter(i=>i!==me&&!d.line.includes(i)).map(i=>`<option value="${i}">${users[i]} · ${dept[i]}</option>`).join('')}</select>`}
function agreeAt(p,val){let d=workDoc;d.agree=d.agree.filter(x=>x!==p);if(val==='합의')d.agree.push(p);dirty=true;route()}
function removeAt(i){agreeAt(workDoc.line.splice(i,1)[0],'결재')}
function move(i){let a=workDoc.line;a.splice(i-1,0,a.splice(i,1)[0]);dirty=true;route()}
function remember(){let {line,agree}=workDoc;if(line.length&&commit(s=>s.lines[me]=structuredClone({line,agree})))toast('내 기본 결재선을 저장했습니다.')}

function editLine(){choose('결재라인 설정',peopleOptions().filter(x=>x.id!==me),workDoc.line,(a,b)=>{workDoc.line=a;workDoc.agree=b;route();if($('#reviewTitle'))stageForm(1)},true,'',true)}
