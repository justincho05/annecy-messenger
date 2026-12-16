import {closeLocalTranslation} from './local_translation.mjs';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {pbkdf2,randomBytes,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {api} from './node_routes.mjs';
import {binary} from './node_binary_http.mjs';
import {languages,preferences} from './node_ai_routes.mjs';
import {dispatch} from './node_dm.mjs';
import {json,parse,length,maxId} from './node_inputs.mjs';
import {initialize,loadSettings,root,startBackups,versionStatus} from './node_runtime.mjs';
import {ApiError,notFound,requireMember,sql,transaction} from './node_store.mjs';
import {admin,installViewer} from './node_workspace.mjs';

loadSettings();
initialize();
installViewer();
const version=versionStatus(), derive=promisify(pbkdf2);
const invite=process.env.CHAT_INVITE_CODE||randomBytes(12).toString('base64url');
const publicFiles=new Map([
  ...['board-polls','channel-board','features','ui-icons','ai-features','ui-language','workspace-ui','ui-surfaces','directory-model','team-directory','ai-search','ui-links'].map(s=>['/'+s+'.js','text/javascript; charset=utf-8']),
  ...['channel-board','workspace-ui','ui-surfaces'].map(s=>['/'+s+'.css','text/css; charset=utf-8']),
  ['/assets/icons/lucide.svg','image/svg+xml'],['/assets/fonts/PretendardVariable.woff2','font/woff2']
]);

function send(res,status,data,type='application/json') {
  const body=Buffer.isBuffer(data)?data:Buffer.from(type==='application/json'?json(data):data);
  res.writeHead(status,{'Content-Type':type,'Content-Length':body.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(body);
}
function equal(a,b) {
  const x=Buffer.from(a??''),y=Buffer.from(b??'');
  return x.length===y.length && timingSafeEqual(x,y);
}
function setCookie(res,token) {
  res.setHeader('Set-Cookie','chat='+token+'; HttpOnly; SameSite=Strict; Path=/'+(process.env.CHAT_SECURE_COOKIE==='1'?'; Secure':''));
}
function identity(req) {
  const token=/(?:^|;\s*)chat=([A-Za-z0-9_-]+)(?:;|$)/.exec(req.headers.cookie??'')?.[1];
  if(!token) return;
  const session=sql("SELECT s.user_id AS uid,s.csrf,u.display_name AS me,u.login_id AS login FROM sessions s JOIN users u ON u.id=s.user_id JOIN workspace_members w ON w.workspace_id=1 AND w.user_id=u.id WHERE s.token=? AND s.expires>? AND w.status='active'").get(token,Date.now()/1000);
  if(session) return {...session,token};
}
async function readData(req) {
  if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json') throw new ApiError(415,'JSON_REQUIRED','JSON 요청이 필요합니다.');
  const chunks=[];
  let bytes=0;
  for await(const chunk of req) {
    bytes+=chunk.length;
    if(bytes>65536) throw new ApiError(413,'BODY_TOO_LARGE','요청이 너무 큽니다.');
    chunks.push(chunk);
  }
  if(!bytes) return {hasBody:false,data:null};
  try {return {hasBody:true,data:parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))) };}
  catch {throw new ApiError(400,'INVALID_JSON','요청을 확인하세요.');}
}

async function auth(res,pathname,data) {
  if(!data||typeof data!=='object'||Array.isArray(data)||!Object.values(data).every(v=>typeof v==='string')) return send(res,400,'요청을 확인하세요.');
  const name=(data.name??'').trim(),password=data.password??'';
  if(pathname==='/login') {
    const [status,value]=await dispatch('login',{name,password});
    if(status!==200) return send(res,status,value);
    setCookie(res,value);return send(res,200,{});
  }
  if(!equal(invite,data.invite)) return send(res,403,'초대 코드를 확인하세요.');
  if(!name||length(name)>32||length(password)<8||length(password)>256) return send(res,422,'이름은 1~32자, 비밀번호는 8~256자로 입력하세요.');
  const salt=randomBytes(16),digest=await derive(password,salt,600000,32,'sha256');
  const token=transaction(true,()=>{
    if(sql('SELECT 1 FROM users WHERE login_id=? OR display_name=?').get(name,name)) return null;
    const {id}=sql('INSERT INTO users(login_id,display_name,password_hash) VALUES(?,?,?) RETURNING id').get(name,name,salt.toString('hex')+':'+digest.toString('hex'));
    sql("INSERT INTO workspace_members VALUES(1,?,'active')").run(id);
    if(!sql('SELECT 1 FROM conversations WHERE workspace_id=1').get()) {
      const insert=sql("INSERT INTO conversations(workspace_id,created_by,kind,name) VALUES(1,?,'private_channel',?)");
      for(const channel of ['팀-라운지','공지사항','프로젝트','디자인']) insert.run(id,channel);
    }
    const token=randomBytes(32).toString('base64url');
    sql('INSERT INTO sessions(token,user_id,csrf,expires) VALUES(?,?,?,?)').run(token,id,randomBytes(32).toString('base64url'),Math.floor(Date.now()/1000)+86400);
    return token;
  });
  if(!token) return send(res,409,'이미 사용 중인 이름입니다.');
  setCookie(res,token);send(res,200,{});
}

function fileRequest(req,pathname,uid,query) {
  const ctx={wid:1n,uid,cid:null,mid:null,position:null,noteFile:null,attachment:query==='?download'};
  if(req.method==='POST' && pathname==='/api/workspaces/1/notes-with-files') return ctx;
  const note=/^\/api\/workspaces\/1\/note-files\/([1-9]\d{0,17})$/.exec(pathname);
  if(req.method==='GET' && note) return {...ctx,noteFile:BigInt(note[1]),attachment:true};
  const board=/^\/api\/workspaces\/1\/conversations\/([1-9]\d{0,17})\/board-files(?:\/([1-9]\d{0,17}))?$/.exec(pathname);
  if(board && (req.method==='GET')===Boolean(board[2])) return {...ctx,cid:BigInt(board[1]),boardUpload:true,boardFile:board[2]?BigInt(board[2]):null};
  const file=/^\/api\/workspaces\/1\/conversations\/([1-9]\d{0,17})\/files(?:\/([1-9]\d{0,17})(?:\/(\d{1,9}))?)?$/.exec(pathname);
  if(file && (req.method==='GET')===Boolean(file[2])) return {...ctx,cid:BigInt(file[1]),mid:file[2]?BigInt(file[2]):null,position:file[3]?Number(file[3]):null};
}

async function handle(req,res) {
  const url=new URL(req.url,'http://localhost');
  const {pathname}=url,method=req.method;
  if(method!=='GET'&&method!=='POST') return send(res,405,'지원하지 않는 요청입니다.');
  if(method==='GET') {
    if(pathname==='/app-version') return send(res,200,version());
    if(pathname==='/') {
      const html=readFileSync(path.join(root,'index.html'),'utf8').replaceAll('TRACE_PAGE_ID',randomBytes(4).toString('hex')).replaceAll('APP_VERSION',version().available);
      return send(res,200,html.replace('<!-- channel-board -->','<link rel="stylesheet" href="/channel-board.css"><script src="/board-polls.js"></script><script src="/channel-board.js"></script>'),'text/html; charset=utf-8');
    }
    if(publicFiles.has(pathname)) return send(res,200,readFileSync(path.join(root,pathname)),publicFiles.get(pathname));
  }
  if(method==='POST'&&(pathname==='/login'||pathname==='/join')) return auth(res,pathname,(await readData(req)).data);
  const session=identity(req);
  if(method==='GET'&&pathname==='/ui-language-data.js') {
    const pref=session?preferences(session.uid).language:'ko';
    const language=Object.hasOwn(languages,pref)?pref:'ko';
    const messages=language==='ko'?{}:JSON.parse(readFileSync(path.join(root,'locales',language+'.json'),'utf8'));
    return send(res,200,'window.messengerLocale='+json({language,messages}).replaceAll('<','\\u003c')+';','text/javascript; charset=utf-8');
  }
  if(!session) throw new ApiError(401,'AUTH_REQUIRED','로그인이 필요합니다.');
  const {uid}=session;
  if(method==='GET' && pathname==='/session') {
    const peers=sql("SELECT u.id,u.display_name FROM workspace_members w JOIN users u ON w.user_id=u.id WHERE w.workspace_id=1 AND w.status='active' AND u.id<>? ORDER BY u.display_name").all(uid).map(p=>[p.id,p.display_name]);
    return send(res,200,{id:uid,me:session.me,login:session.login,csrf:session.csrf,workspace_admin:admin(1n,uid),peers});
  }
  if(method==='POST'&&!equal(session.csrf,req.headers['x-csrf-token'])) throw new ApiError(403,'CSRF_CHECK_FAILED','세션을 확인하세요.');
  if(method==='POST' && pathname==='/logout') {
    sql('DELETE FROM sessions WHERE token=?').run(session.token);setCookie(res,'');return send(res,200,{});
  }
  const file=fileRequest(req,pathname,uid,url.search);
  if(file) {requireMember(1n,uid);return binary(req,res,file,send);}
  const match=/^\/api\/workspaces\/([1-9]\d{0,18})\/([a-z0-9/-]+)$/.exec(pathname);
  if(!match||BigInt(match[1])>maxId) notFound();
  const ids=[];
  const route=match[2].split('/').map(part=>{
    if(/^[a-z]+(?:-[a-z]+)*$/.test(part)) return part;
    if(!/^[1-9]\d{0,18}$/.test(part)||BigInt(part)>maxId) notFound();
    ids.push(BigInt(part));return '#';
  }).join('/');
  const payload=method==='POST'?await readData(req):{};
  const [status,result]=await api(method,route,{wid:BigInt(match[1]),cid:ids[0],mid:ids[1],uid,query:url.searchParams,...payload});
  send(res,status,result);
}

const server=http.createServer((req,res)=>handle(req,res).catch(err=>{
  if(res.headersSent||res.destroyed) {res.destroy();return;}
  const busy=[5,6].includes(err.errcode & 255);
  const status=busy?503:err instanceof ApiError?err.status:500;
  if(status===500) console.error('요청 처리 실패',err.name,err.code??'');
  send(res,status,{error:{code:busy?'DATABASE_BUSY':status===500?'INTERNAL_ERROR':err.code,message:busy||status===500?'잠시 후 다시 시도해 주세요.':err.message}});
}));
server.listen(Number(process.env.PORT??8766),process.env.HOST||'0.0.0.0',()=>{
  if(!process.env.CHAT_INVITE_CODE && process.stdout.isTTY) console.log('가입 초대 코드 '+invite);
  console.log('Annecy Talk | 포트 '+server.address().port);
  startBackups();
});
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>{closeLocalTranslation();server.close();});
