function filesView(){if($('#fileCount'))$('#fileCount').textContent=workDoc.files.length+'개';$('#files').innerHTML=workDoc.files.map((a,i)=>`<div class="entry"><span class="grow">${E(a.name)} · ${money(a.size)} B</span>${btn('다운로드',`fileDraft(${i})`)}${btn('삭제',`removeFile(${i})`)}</div>`).join('')}
function fileDraft(i){let a=workDoc.files[i];download(new Blob([Uint8Array.from(atob(a.data),c=>c.charCodeAt(0))]),a.name)}
async function attach(files){let d=workDoc,add=[...files];if(busy)return
if([...d.files,...add].reduce((s,f)=>s+f.size,0)>1048576)return alert('합계 1MB를 초과합니다.')
busy=true;try{for(let f of add){let data=await new Promise((res,rej)=>{let r=new FileReader();r.onload=()=>res(r.result.split(',')[1]);r.onerror=rej;r.readAsDataURL(f)});d.files.push({name:f.name,size:f.size,data});dirty=true}filesView()}catch{alert('파일을 읽을 수 없습니다.')}finally{busy=false}}

function saveFile(id,i){let d=get(id);if(!match(d,0))return;let a=d.files[i];download(new Blob([Uint8Array.from(atob(a.data),c=>c.charCodeAt(0))],{type:'application/octet-stream'}),a.name)}

function rowAttachments(){
let d=workDoc,r=d.erp?.costs?.[activeCost],panel=$('#lineDetail')
if(!panel||!r)return
$('#lineFiles')?.remove()
panel.insertAdjacentHTML('beforeend',`<div id="lineFiles" class="chipBox"><b>행 첨부파일</b>${btn('파일 추가',`$('#newProof').click()`)}<input hidden id="newProof" type="file" multiple>${btn('기존 첨부 선택','selectProofFiles()')}${(r.attachments||[]).map((n,i)=>`<button class="tagPick" onclick="detachProof(${i})">${E(d.files[n]?.name)} ×</button>`).join('')}</div>`)
$('#newProof').onchange=async e=>{
if(busy)return
let start=d.files.length
await attach(e.target.files)
for(let j=start;j<d.files.length;j++)(r.attachments??=[]).push(j)
rowAttachments()
}
}
function selectProofFiles(){
let r=workDoc.erp.costs[activeCost]
choose('지출 증빙 첨부파일',workDoc.files.map((f,id)=>({id,name:f.name})),r.attachments||[],a=>{r.attachments=a;rowAttachments()})
}
function detachProof(i){workDoc.erp.costs[activeCost].attachments.splice(i,1);dirty=true;rowAttachments()}
function removeFile(i){
if(busy)return
workDoc.files.splice(i,1)
for(let row of workDoc.erp?.costs||[])if(row.attachments)row.attachments=row.attachments.filter(j=>i!==j).map(j=>j>i?j-1:j)
dirty=true;filesView();rowAttachments()
}
