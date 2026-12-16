import {mkdtemp,open,rm} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {requireChannel} from './node_board.mjs';
import {upload,download} from './node_files.mjs';
import {ApiError,requireAccess} from './node_store.mjs';
import {length,parse,noteData} from './node_inputs.mjs';

const maxFile=30*1024*1024;
function fail(status,message) {throw new ApiError(status,'FILE_REQUEST',message);}
function file(name,size) {
  if(typeof name!=='string'||!name.trim()||length(name)>255||/[\u0000-\u001f/\\]/.test(name)) fail(422,'파일 이름을 확인하세요.');
  if(!Number.isSafeInteger(size)||size<0||size>maxFile) fail(413,'파일 한 개당 최대 30MB입니다.');
  return {name,size};
}
async function receive(req,ctx,spool) {
  const headers=req.headers, note=ctx.cid===null, board=ctx.boardUpload;
  if(!/^\d{1,18}$/.test(headers['content-length']??'')) fail(411,'파일 크기가 필요합니다.');
  const size=Number(headers['content-length']);
  const album=!note && !board && Object.hasOwn(headers,'x-album-metadata-length');
  const key=headers['x-file-key']??'';
  let metaSize=0,files,notePayload=null,boardPayload=null;
  if(note||board||album) {
    metaSize=Number(headers[board?'x-board-metadata-length':note?'x-note-metadata-length':'x-album-metadata-length']);
    if(!Number.isInteger(metaSize)||metaSize<=0||metaSize>Math.min(size,(note||board)?65536:1048576)) fail(422,'첨부 목록을 확인하세요.');
    if((note||board) && size-metaSize>100*1024**2) fail(413,'첨부 합계는 100MB까지입니다.');
    if(album && !/^bundle-[0-9a-f]{32}$/.test(key)) fail(422,'파일 요청 키를 확인하세요.');
  } else {
    if(!/^[A-Za-z0-9-]{1,128}$/.test(key)) fail(422,'파일 요청 키를 확인하세요.');
    let name;
    try {name=decodeURIComponent(headers['x-filename']??'').trim();} catch {fail(422,'파일 이름을 확인하세요.');}
    files=[file(name,size)];
  }
  const prefix=Buffer.alloc(metaSize);
  let received=0,filled=0;
  const handle=await open(spool,'wx',0o600);
  try {
    for await(const chunk of req) {
      received+=chunk.length;
      if(received>size) fail(400,'파일 크기를 확인하세요.');
      let offset=0;
      if(filled<metaSize) {
        offset=Math.min(chunk.length,metaSize-filled);
        chunk.copy(prefix,filled,0,offset); filled+=offset;
        if(filled===metaSize) {
          let meta;
          try {meta=parse(prefix.toString('utf8'));} catch {fail(422,'첨부 목록을 확인하세요.');}
          if(note||board) {
            if(!Array.isArray(meta?.files)||!meta.files.length||meta.files.length>100) fail(422,'첨부 목록을 확인하세요.');
            const {files:list,...payload}=meta;
            if(board) boardPayload=payload;
            else notePayload=noteData(payload,ctx.uid,true);
            files=list.map(f=>file(f?.name,f?.size));
          } else {
            if(!Array.isArray(meta)||meta.length<2) fail(422,'첨부 목록을 확인하세요.');
            files=meta.map(entry=>{if(!Array.isArray(entry)||entry.length!==2) fail(422,'첨부 목록을 확인하세요.');return file(...entry);});
          }
          if(files.reduce((n,f)=>n+f.size,0)!==size-metaSize) fail(422,'첨부 목록과 크기가 다릅니다.');
        }
      }
      if(chunk.length>offset) await handle.writeFile(chunk.subarray(offset));
    }
    if(received!==size||!files) fail(400,'파일 전송이 중단되었습니다.');
  } finally {await handle.close();}
  return upload({...ctx,spool,files,album,board:boardPayload,note:notePayload,key});
}
export async function binary(req,res,ctx,send) {
  if(ctx.boardUpload) requireChannel(ctx);
  else if(ctx.cid!==null) requireAccess(ctx);
  const directory=await mkdtemp(path.join(tmpdir(),'annecy-transfer-'));
  const spool=path.join(directory,'content');
  try {
    if(req.method==='POST') {
      const [status,result]=await receive(req,ctx,spool);
      return send(res,status,result);
    }
    const range=ctx.noteFile===null?req.headers.range:null;
    const [status,result]=download({...ctx,range,spool});
    if(status===416) { res.writeHead(416,{'Content-Range':'bytes */'+result.size});res.end();return; }
    const disposition=ctx.attachment||result.media_type==='application/octet-stream'?'attachment':'inline';
    const headers={'Content-Type':result.media_type,'Content-Length':result.length,
      'Content-Disposition':disposition+"; filename*=UTF-8''"+encodeURIComponent(result.filename).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16)),
      'Cache-Control':'private, no-store','Content-Security-Policy':"sandbox; default-src 'none'",'X-Content-Type-Options':'nosniff'};
    if(ctx.noteFile===null) headers['Accept-Ranges']='bytes';
    if(status===206) headers['Content-Range']='bytes '+result.start+'-'+result.end+'/'+result.size;
    res.writeHead(status,headers);
    await pipeline(createReadStream(spool),res);
  } finally {await rm(spool,{force:true});await rm(directory,{recursive:true,force:true});}
}
