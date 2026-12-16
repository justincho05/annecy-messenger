import {pollConfig,checkPreviousPoll,createPoll,pollsFor,changePoll} from './node_polls.mjs';
import {sql, requireAccess, notFound, ApiError, transaction} from './node_store.mjs';
import {fields, length, invalid, options, numberParam, maxId} from './node_inputs.mjs';

export function requireChannel(ctx) {
  requireAccess(ctx);
  if (!sql(`SELECT 1 FROM conversations c WHERE c.id=? AND c.workspace_id=? AND c.kind!='direct'
      AND NOT EXISTS (SELECT 1 FROM personal_conversations WHERE conversation_id=c.id)`).get(ctx.cid,ctx.wid)) notFound();
}

function validate(data, post) {
  fields(data,...(post ? ['title','body','key'] : ['body','key']));
  const valid = (s,n) => typeof s==='string' && s.trim() && !s.includes('\0') && length(s)<=n;
  if (!valid(data.key,128) || !valid(data.body,post?10000:4000) || (post && !valid(data.title,120))) invalid();
}

function conflict() {
  throw new ApiError(409,'KEY_CONFLICT','이미 다른 내용에 사용된 요청 키입니다.');
}

// Called inside the same write transaction as the file inserts, after upload completes.
export function boardRecord(ctx) {
  requireChannel(ctx);
  const {cid,uid,board} = ctx;
  const config=board && Object.hasOwn(board,'poll') ? pollConfig(board.poll) : null;
  if (config) {
    const {poll,...post}=board;
    validate(post,true);
  } else validate(board,true);
  const {title,body,key} = board;
  const prior = sql('SELECT id,title,body FROM board_posts WHERE conversation_id=? AND author_id=? AND request_key=?').get(cid,uid,key);
  if (prior) {
    if (prior.title!==title || prior.body!==body || !checkPreviousPoll(prior.id,config)) conflict();
    return {id:prior.id,old:sql('SELECT filename,digest FROM board_files WHERE post_id=? ORDER BY id').all(prior.id)};
  }
  const record=sql('INSERT INTO board_posts(conversation_id,author_id,request_key,title,body) VALUES(?,?,?,?,?) RETURNING id')
    .get(cid,uid,key,title,body);
  if(config) createPoll(record.id,config);
  return record;
}

export function boardRoute(method,route,ctx) {
  return transaction(method==='POST',()=>{
    requireChannel(ctx);
    const {cid,uid,mid,data,query}=ctx;
    if(method==='POST' && route==='conversations/#/board/#/vote') return changePoll(ctx,false);
    if(method==='POST' && route==='conversations/#/board/#/close-poll') return changePoll(ctx,true);
    if (route==='conversations/#/board') {
      if (method==='POST') {
        const record=boardRecord({...ctx,board:data});
        if (record.old?.length) conflict();
        return [record.old?200:201,{id:record.id}];
      }
      const {before,after,from}=options(query,['before','after','from']);
      if (before && after) invalid();
      const newer=after ? numberParam(after) : 0;
      const counts=from ? sql(`SELECT p.id,count(c.id) AS comments FROM board_posts p
        LEFT JOIN board_comments c ON c.post_id=p.id WHERE p.conversation_id=? AND p.id BETWEEN ? AND ?
        GROUP BY p.id ORDER BY p.id`).all(cid,numberParam(from),newer) : [];
      const items=sql(`SELECT p.id,p.title,p.body,p.created_at,u.display_name AS author,
          (SELECT count(*) FROM board_comments WHERE post_id=p.id) AS comments
        FROM board_posts p JOIN users u ON u.id=p.author_id
        WHERE p.conversation_id=? AND p.id<? AND p.id>? ORDER BY p.id ${after?'ASC':'DESC'} LIMIT 21`)
        .all(cid,before?numberParam(before):maxId,newer);
      const files=sql('SELECT id,filename,media_type,size FROM board_files WHERE post_id=? ORDER BY id');
      const page=items.slice(0,20);
      const start=counts.length ? counts[0].id : after ? page[0]?.id : page.at(-1)?.id;
      const end=after ? page.at(-1)?.id ?? newer : page[0]?.id;
      const polls=start ? pollsFor(ctx,start,end) : new Map();
      for(const row of counts) if(polls.has(row.id)) row.poll=polls.get(row.id);
      return [200,{counts,more:items.length>20,items:page.map(p=>({...p,files:files.all(p.id),poll:polls.get(p.id)}))}];
    }
    if (route!=='conversations/#/board/#/comments' ||
        !sql('SELECT 1 FROM board_posts WHERE id=? AND conversation_id=?').get(mid,cid)) notFound();
    if (method==='GET') {
      const {after}=options(query,['after']);
      const items=sql(`SELECT c.id,c.body,c.created_at,u.display_name AS author
        FROM board_comments c JOIN users u ON u.id=c.author_id
        WHERE c.post_id=? AND c.id>? ORDER BY c.id LIMIT 101`).all(mid,after?numberParam(after):0);
      return [200,{items:items.slice(0,100),more:items.length>100}];
    }
    validate(data,false);
    const prior=sql('SELECT id,body FROM board_comments WHERE post_id=? AND author_id=? AND request_key=?').get(mid,uid,data.key);
    if (prior && prior.body!==data.body) conflict();
    if (prior) return [200,{id:prior.id}];
    return [201,sql('INSERT INTO board_comments(post_id,author_id,request_key,body) VALUES(?,?,?,?) RETURNING id')
      .get(mid,uid,data.key,data.body)];
  });
}
