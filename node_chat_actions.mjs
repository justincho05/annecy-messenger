import { sql, visible, withReplies, notFound, ApiError } from './node_store.mjs';

function invalid(message) { throw new ApiError(422,'VALIDATION_ERROR',message); }
const emojis = new Set(['👍','❤️','🎉','👀']);

export function syncMentions(cid, uid, parent, reply, body) {
  const next = new Set();
  if (body?.includes('@')) {
    const rows = sql(`SELECT u.display_name,u.id,p.department FROM users u LEFT JOIN employee_profiles p ON p.user_id=u.id JOIN conversation_access a
      ON u.id=a.user_id WHERE a.conversation_id=? ORDER BY length(u.display_name) DESC`).all(cid);
    const people = new Map(rows.map(row => [row.display_name, row.id]));
    const teams = new Map();
    for (const row of rows) {
      const department = row.department?.trim();
      if (!department) continue;
      const tag = '[' + department + ']';
      if (!teams.has(tag)) teams.set(tag, []);
      teams.get(tag).push(row.id);
    }
    const names = [...people.keys(), ...teams.keys()].sort((a,b) => b.length-a.length).map(name => RegExp.escape(name)).join('|');
    const pattern = new RegExp('(?<![\\p{L}\\p{N}_@])@(' + names + ')(?![\\p{L}\\p{N}_])', 'gu');
    for (const match of body.matchAll(pattern)) {
      const recipients = teams.get(match[1]) ?? [people.get(match[1])];
      for (const recipient of recipients) {
        if (recipient != null && recipient !== BigInt(uid)) next.add(recipient);
      }
    }
  }
  const old = sql('SELECT recipient FROM mentions WHERE parent_id=? AND reply_id=?').all(parent,reply);
  for (const { recipient } of old) {
    if (!next.delete(recipient)) sql('DELETE FROM mentions WHERE parent_id=? AND reply_id=? AND recipient=?').run(parent,reply,recipient);
  }
  for (const recipient of next) sql('INSERT INTO mentions(parent_id,reply_id,recipient) VALUES(?,?,?)').run(parent,reply,recipient);
}

export function changeContent({wid,cid,uid,id,kind,action,body}) {
  const isReply = kind==='thread_replies';
  const query = isReply ? 'SELECT parent_id,author_id AS author,removed,created_at FROM replies'
    : 'SELECT id AS parent_id,sender_id AS author,removed,created_at FROM visible';
  const row = sql(withReplies + "SELECT *,julianday('now')<=julianday(created_at,'+5 minutes') AS can_delete FROM ("+query+" WHERE id=$id)")
    .get({wid,cid,uid,id});
  if (!row) notFound();
  if (action==='hide') {
    sql('INSERT OR IGNORE INTO hidden_content VALUES(?,?,?)').run(uid,kind,id);
    return [200,{}];
  }
  if (row.author!==BigInt(uid)) throw new ApiError(403,'NOT_AUTHOR','작성자만 변경할 수 있습니다.');
  if (row.removed) throw new ApiError(409,'MESSAGE_REMOVED','이미 삭제된 메시지입니다.');
  if (action==='delete' && !row.can_delete) throw new ApiError(403,'DELETE_EXPIRED','보낸 뒤 5분이 지나 모두에게서 삭제할 수 없습니다.');
  if (action==='edit' && (typeof body!=='string' || !body.trim() || [...body].length>4000)) invalid('메시지는 1~4000자로 입력하세요.');
  sql('INSERT INTO content_changes VALUES(?,?,?) ON CONFLICT(kind,item_id) DO UPDATE SET body=excluded.body').run(kind,id,body);
  syncMentions(cid,uid,row.parent_id,isReply?id:0,body);
  return [200,{}];
}

export function reaction({uid,id,reply,emoji,enabled}) {
  if (!emojis.has(emoji) || typeof enabled!=='boolean') invalid('반응을 확인하세요.');
  const [table,key] = reply ? ['reply_reactions','reply_id'] : ['message_reactions','parent_id'];
  if (enabled) sql('INSERT OR IGNORE INTO '+table+' VALUES(?,?,?)').run(id,emoji,uid);
  else sql('DELETE FROM '+table+' WHERE '+key+'=? AND emoji=? AND user_id=?').run(id,emoji,uid);
  return [200,{}];
}

export function thread({wid,cid,uid,mid,action,data}) {
  const params = {wid,cid,uid,mid};
  if (action==='reply-reaction') {
    if (!sql(withReplies+'SELECT 1 FROM replies WHERE id=$mid').get(params)) notFound();
    return reaction({uid,id:mid,reply:true,...data});
  }
  const parent = sql(visible+'SELECT m.body,m.sender_id AS author_id,u.display_name AS author FROM visible m JOIN users u ON u.id=m.sender_id WHERE m.id=$mid').get(params);
  if (!parent) notFound();
  if (action==='reply') {
    const {body,key} = data;
    if (typeof body!=='string' || !body.trim() || [...body].length>4000 || typeof key!=='string' || !key || [...key].length>128) invalid('답장 내용과 요청 키를 확인하세요.');
    const existing = sql('SELECT body FROM thread_replies WHERE parent_id=? AND author_id=? AND request_key=?').get(mid,uid,key);
    if (existing && existing.body!==body) throw new ApiError(409,'KEY_CONFLICT','요청 키가 이미 사용되었습니다.');
    if (!existing) {
      const {id} = sql('INSERT INTO thread_replies(parent_id,author_id,request_key,body) VALUES(?,?,?,?) RETURNING id').get(mid,uid,key,body);
      syncMentions(cid,uid,mid,id,body);
    }
    return [existing?200:201,{}];
  }
  if (action==='thread-read') {
    if (!sql('SELECT 1 FROM thread_replies WHERE parent_id=? AND id=?').get(mid,data.reply_id)) notFound();
    sql(`INSERT INTO thread_reads VALUES(?,?,?) ON CONFLICT(user_id,parent_id)
      DO UPDATE SET last_reply_id=max(last_reply_id,excluded.last_reply_id)`).run(uid,mid,data.reply_id);
    return [200,{}];
  }
  if (action==='reaction') return reaction({uid,id:mid,reply:false,...data});
  const replies = sql(withReplies+`SELECT r.id,r.body,r.created_at,r.author_id,u.display_name AS author FROM replies r
    JOIN users u ON u.id=r.author_id WHERE r.parent_id=$mid ORDER BY r.id`).all(params);
  const reactions = sql('SELECT emoji,count(*) AS total,max(user_id=?) AS mine FROM message_reactions WHERE parent_id=? GROUP BY emoji').all(uid,mid);
  return [200,{parent,replies,reactions}];
}

export function activity({wid,cid,uid}) {
  const params = {wid,cid,uid};
  const replies = sql(withReplies+`SELECT r.parent_id,r.id,r.body,r.removed,r.created_at,r.author_id,u.display_name AS author
    FROM replies r JOIN users u ON u.id=r.author_id ORDER BY r.id`).all(params);
  const changes = sql(visible+'SELECT id,body,removed FROM visible WHERE changed').all(params);
  const reactions = (table, key, source) => sql(withReplies+`SELECT a.${key} AS id,a.emoji,count(*) AS total,max(a.user_id=$uid) AS mine FROM ${table} a
    JOIN ${source} s ON s.id=a.${key} GROUP BY a.${key},a.emoji`).all(params);
  return [200,{replies,changes,message_reactions:reactions('message_reactions','parent_id','visible'),
    reply_reactions:reactions('reply_reactions','reply_id','replies')}];
}
