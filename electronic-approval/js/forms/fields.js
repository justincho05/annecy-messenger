function field(x,i,d){let v=d.fields[i]||'',options=x.split(':')[1];return `<label>${labelOf(x)}${x.includes('?')?' (선택)':' *'}${options?`<select id="f${i}">${options.split('/').map(t=>`<option ${v===t?'selected':''}>${t}</option>`).join('')}</select>`:`<input id="f${i}" type="${x.includes('@')?'date':'text'}" maxlength="250" value="${E(v)}">`}</label>`}

const formTitle=k=>forms[k].name
function inputX(key,type='text',fallback='',req=false,options=null){
let val=workDoc.erp.data[key]??fallback,attrs=`data-x="${key}" aria-label="${key}" ${req?'required':''}`
if(options)return `<select ${attrs}>${options.map(x=>`<option value="${E(x)}" ${String(val)===x?'selected':''}>${E(x)||'선택'}</option>`).join('')}</select>`
return type==='area'?`<textarea ${attrs} rows="3">${E(val)}</textarea>`:`<input ${attrs} type="${type}" ${type==='number'?'min="0" step="any"':''} value="${E(val)}">`}
function radiosX(key,opts,fallback){
let val=workDoc.erp.data[key]||fallback||opts[0]
return `<div class="choices">${opts.map(v=>`<label><input type="radio" data-x="${key}" name="r${key}" value="${v}" ${val===v?'checked':''}>${v}</label>`).join('')}</div>`}
const X=key=>document.querySelector('#special [data-x="'+key+'"]'),rowX=(label,child,wide=false)=>`<div class="xrow ${wide?'wide':''}"><b>${label}</b><div>${child}</div></div>`,titleX=t=>`<h3 class="wide">· ${t}</h3>`
function dataX(){let data={};for(let x of all('#special [data-x]'))if(!x.disabled&&(x.type!=='radio'||x.checked))data[x.dataset.x]=x.value.trim();return data}

function showX(key,yes){let el=X(key);if(!el)return;let row=el.closest('.xrow');row.hidden=!yes;row.querySelectorAll('input,select,textarea').forEach(x=>x.disabled=!yes)}
