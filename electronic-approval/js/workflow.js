const action=(d,i=d.step)=>d.agree.includes(d.line[i])?'합의':'승인',current=d=>d.state==='진행'?d.line[d.step]:null

function executors(d){return d.execs??(d.exec==null?[]:[d.exec])}
function pendingExec(d){return executors(d).filter(p=>!d.finished?.includes(p))}

function del(id){let d=get(id);if(d.owner===me&&d.state==='임시저장'&&confirm('이 임시문서를 삭제할까요?')&&commit(s=>s.docs=s.docs.filter(x=>x.id!==id))){modal.close();render()}}
function processDoc(id,a){
let d=structuredClone(get(id)),note=$('#opinion')?.value.trim()||''
if(a==='회수'){if(d.owner!==me||current(d)===null||d.step||!confirm('이 상신을 회수할까요?'))return;d.state='회수'}
else if(a==='시행 완료'){if(!match(d,8)||d.executed||!pendingExec(d).includes(me))return;(d.finished??=[]).push(me);if(!pendingExec(d).length)d.executed=now()}
else if(a==='회람'){if(d.owner!==me||d.state!=='종결')return;let updated=selected('receivers'),added=updated.filter(p=>!d.receivers?.includes(p)),removed=(d.receivers||[]).filter(p=>!updated.includes(p));if(removed.some(p=>d.read?.includes(p)))return alert('이미 열람한 수신자는 제외할 수 없습니다.');if(!added.length&&!removed.length)return alert('수신자를 추가하거나 제외하세요.');d.receivers=updated;note=[...added.map(p=>'추가 '+users[p]),...removed.map(p=>'제외 '+users[p])].join(', ')}
else if(a==='열람 확인'){if(!match(d,7)||d.read?.includes(me))return;(d.read??=[]).push(me)}
else {
if(current(d)!==me)return
if(d.cancellation&&a===action(d)){let error=attendance.check(d,true);if(error)return alert(error)}
if(a==='반려'){if(!note)return alert('반려 사유를 입력하세요.');d.state='반려'}
else if(a===action(d)){if(++d.step===d.line.length)d.state='종결'}else return}
d.at=now();d.logs.push({at:d.at,who:me,action:a,note,round:d.round})
if(commit(s=>s.docs[s.docs.findIndex(x=>x.id===id)]=d)){modal.close();go();if(match(d,0))detail(id);else toast(a+' 처리했습니다.')}}
