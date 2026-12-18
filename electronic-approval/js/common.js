const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],modal=$('dialog'),app=$('#app'),key='annecy.work.approval.2'
const E=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const now=()=>new Date().toLocaleString('sv-SE'),today=()=>now().slice(0,10),money=n=>Number(n).toLocaleString('ko-KR'),num=d=>'AP-'+String(d.id).padStart(5,'0')

const opt=(arr,val)=>arr.map((x,i)=>`<option value="${i}" ${i==val?'selected':''}>${E(x)}</option>`).join('')
const person=(val,exclude=me,empty='없음')=>`<option value="">${empty}</option>`+ids.filter(i=>i!==exclude).map(i=>`<option value="${i}" ${val===i?'selected':''}>${users[i]} · ${dept[i]}</option>`).join('')

function toast(t){$('#toast').textContent=t;clearTimeout(timer);timer=setTimeout(()=>$('#toast').textContent='',3600)}

function popup(html){modal.innerHTML=`<header class="noprint"><b>아네시 워크스　 /　전자결재</b>${btn('닫기 ×','modal.close()')}</header><br>`+html;if(!modal.open)modal.showModal();modal.scrollTop=0}

function download(blob,name){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}

function labelOf(x){return x.split(':')[0].replace(/[@?]/g,'')}
function checks(name,a,exclude=me){return `<div class="checks">${ids.filter(x=>x!==exclude).map(x=>`<label><input type="checkbox" name="${name}" value="${x}" ${a.includes(x)?'checked':''}> ${users[x]}</label>`).join('')}</div>`}
function selected(name){return all(`input[name="${name}"]:checked`).map(e=>+e.value)}

function selectRows(el,key){for(let c of all(`input[name="${key}"]`))c.checked=el.checked}
function syncRows(key){let a=selected(key).length,b=$('#'+key+'All'),n=all(`input[name="${key}"]`).length;b.checked=a===n&&n>0;b.indeterminate=a>0&&a<n}
