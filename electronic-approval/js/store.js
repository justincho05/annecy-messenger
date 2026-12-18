const users=['한봄 매니저','이서진 파트장','오윤하 실장','박정우 대표이사','김하늘 매니저','유지수 팀장','송민재 매니저'],dept=['브랜드운영팀','브랜드운영팀','기획실','경영진','인사팀','재무팀','디자인팀'],ids=users.map((_,i)=>i)

function blank(kind=0,owner=me){return {owner,kind,title:'',line:[1,2,3].filter(x=>x!==owner),agree:[],cc:[],exec:null,due:'',refs:[],files:[],fields:{},items:[],body:'',memo:'',level:'1등급',type:'일반문서',keep:'영구보존',priority:'보통',folder:'미분류',logs:[],state:'임시저장',step:0,round:0,at:now(),created:now()}}
function seed(){
let docs=['신규 패키지 시안 검토 요청','겨울 캠페인 촬영 일정 품의','협력사 인쇄 샘플 확인','연차휴가 신청','브랜드 가이드 개정 안내','촬영 소품비 정산','신제품 상세 페이지 제작 협조','상반기 교육 결과 공유','매장 방문 결과 보고','분기별 운영 계획'].map((title,i)=>{
let owner=[6,0,0,0,1,0,6,4,0,0][i],d=blank([3,0,1,2,13,6,3,9,4,0][i],owner)
let line=[[0,1,2],[1,2,3],[1],[1,2],[2],[5,3],[0,1],[5],[1],[1,2,3]][i],state=['진행','진행','종결','반려','종결','임시저장','진행','종결','종결','회수'][i]
let at=new Date(Date.now()-(i*24+1)*3600000).toLocaleString('sv-SE'),step=state==='종결'?line.length:i===1?1:0
Object.assign(d,{id:10-i,title,line,state,step,at,created:at,round:i===5?0:1,body:['출시 전 컬러와 표기 사항 검토를 요청드립니다.','스튜디오 촬영 및 후반 작업 일정을 확정하고자 합니다.','본 인쇄 진행 전 별색 견본을 확인합니다.','개인 일정으로 연차를 신청합니다.','새 로고 적용 기준을 배포합니다.','제품 촬영에 사용한 배경지 비용입니다.','모바일 시안의 문구 확인을 요청합니다.','실무 교육 결과를 공유합니다.','매장 진열 상태와 개선점을 보고합니다.','분기 운영 계획을 검토해 주세요.'][i],cc:i===7?[0]:[],exec:i===4?0:null,priority:i===0?'긴급':'보통',agree:i===6?[0]:[],folder:i===5?'정산':'업무'})
if(i===5)d.items=[['배경지',2,38000]]
if(forms[d.kind].date)d.start=d.end=at.slice(0,10)
d.fields=[['브랜드운영팀',today()],['캠페인 준비','콘텐츠 확보'],['인쇄소','색상 확인'],['연차','동료 매니저'],[today(),today()],['','법인카드'],['브랜드운영팀',today()],['기획 교육','교육센터',today()],['매장','진열 확인'],['운영 개선','비용 절감']][i]
if(i===2){d.from='13:00';d.to='16:00'}
let log=(who,action,note='')=>d.logs.push({at,who,action,note,round:d.round})
log(owner,i===5?'임시저장':'상신');line.slice(0,step).forEach(p=>log(p,'승인'));if(i===3)log(1,'반려','업무 인계 일정을 추가해 주세요.');if(i===9)log(0,'회수')
return d})
return {docs,calendarRows:{},stars:{},favorites:{},lines:{},seq:10}}

function initial(){
let old=JSON.parse(localStorage.getItem('annecy.approval.local.v1')||'null'),s=seed()
if(old?.length){s.docs=old.map(x=>{let map=i=>[0,1,3][i],d=blank(x.kind,map(x.owner));return {...d,...x,owner:map(x.owner),line:x.line.map(map),created:x.logs[0].at,round:1,body:E(x.body),logs:x.logs.map(l=>({...l,who:map(l.who),round:1}))}});s.seq=Math.max(...s.docs.map(x=>x.id))}
return s}
let raw=localStorage.getItem(key),db=raw?JSON.parse(raw):initial(),me=0,view=0,formGroup=0,workDoc=null,dirty=false,timer,filter={},busy=false

function commit(change){
if(raw!==localStorage.getItem(key)){alert('다른 창에서 변경했습니다. 새로고침 후 다시 확인하세요.');return false}
let next=structuredClone(db);change(next)
try{let s=JSON.stringify(next);localStorage.setItem(key,s);raw=s;db=next;return true}catch{alert('브라우저 저장 용량이 부족합니다. 첨부파일을 줄여 주세요.');return false}}
const get=id=>db.docs.find(d=>d.id===id),starred=(id,k='stars')=>db[k][me]?.includes(id)
function star(id,k='stars'){if(commit(s=>{let a=s[k][me]??=[];if(a.includes(id))a.splice(a.indexOf(id),1);else a.push(id)})){if(k==='favorites')catalogRows();else rows()}}

function resetDemo(){if(confirm('현재 체험판 문서와 첨부를 모두 예시로 교체할까요?')&&commit(s=>Object.assign(s,seed()))){modal.close();me=0;go()}}
