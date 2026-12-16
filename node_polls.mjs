import {sql, ApiError, notFound} from './node_store.mjs';
import {fields, invalid, length} from './node_inputs.mjs';

export function pollConfig(data) {
  const {choices,multiple,anonymous,ends_at}=fields(data,'choices','multiple','anonymous','ends_at');
  if (!Array.isArray(choices) || choices.length<2 || choices.length>10 ||
      choices.some(s=>typeof s!=='string'||!s.trim()||s.includes('\0')||length(s)>100))
    invalid('투표 항목을 2~10개 입력하세요.');
  const labels=choices.map(s=>s.trim().normalize());
  if (new Set(labels.map(s=>s.toLowerCase())).size!==labels.length) invalid('중복된 투표 항목이 있습니다.');
  if (typeof multiple!=='boolean'||typeof anonymous!=='boolean'||
      (ends_at!==null && (!Number.isSafeInteger(ends_at)||ends_at>8640000000000000))) invalid();
  return {choices:JSON.stringify(labels),multiple:Number(multiple),anonymous:Number(anonymous),ends_at};
}

export function checkPreviousPoll(postId,config) {
  const old=sql('SELECT choices,multiple,anonymous,ends_at FROM board_polls WHERE post_id=?').get(postId);
  if (!old || !config) return !old && !config;
  return old.choices===config.choices && Boolean(old.multiple)===Boolean(config.multiple)
    && Boolean(old.anonymous)===Boolean(config.anonymous) && old.ends_at==config.ends_at;
}

export function createPoll(postId,config) {
  if (config.ends_at!==null && config.ends_at<=Date.now()) invalid('마감은 현재보다 나중으로 설정하세요.');
  sql('INSERT INTO board_polls(post_id,choices,multiple,anonymous,ends_at) VALUES(?,?,?,?,?)')
    .run(postId,config.choices,config.multiple,config.anonymous,config.ends_at);
}

const closed=p=>p.closed_at!==null || (p.ends_at!==null && p.ends_at<=Date.now());

// Board reads and writes run under requireChannel inside the board transaction.
// Never return voter IDs. Anonymous results contain only counts and the viewer's own choices.
export function pollsFor({cid,uid},first,last) {
  const polls=new Map();
  const rows=sql(`SELECT t.*,p.author_id FROM board_posts p JOIN board_polls t ON t.post_id=p.id
    WHERE p.conversation_id=? AND p.id BETWEEN ? AND ?`).all(cid,first,last);
  for(const row of rows) {
    const anonymous=Boolean(row.anonymous);
    polls.set(row.post_id,{
      id:row.post_id, multiple:Boolean(row.multiple), anonymous, ends_at:row.ends_at,
      closed:closed(row), owner:uid===row.author_id, revision:row.revision, participants:0, mine:[],
      choices:JSON.parse(row.choices).map(label=>({label,count:0,...(anonymous?{}:{voters:[]})}))
    });
  }
  if (!rows.length) return polls;
  const votes=sql(`SELECT v.post_id,v.user_id,v.choice,CASE WHEN t.anonymous=0 THEN u.display_name END AS voter
    FROM board_posts p JOIN board_polls t ON t.post_id=p.id JOIN board_votes v ON v.post_id=p.id
    JOIN users u ON u.id=v.user_id WHERE p.conversation_id=? AND p.id BETWEEN ? AND ?
    ORDER BY v.post_id,v.user_id,v.choice`).all(cid,first,last);
  let prev;
  for(const vote of votes) {
    const poll=polls.get(vote.post_id),choice=poll.choices[vote.choice];
    if (prev?.post_id!==vote.post_id || prev.user_id!==vote.user_id) poll.participants++;
    prev=vote;
    choice.count++;
    if (!poll.anonymous) choice.voters.push(vote.voter);
    if (vote.user_id===uid) poll.mine.push(Number(vote.choice));
  }
  return polls;
}

export function changePoll(ctx,close) {
  const {mid,cid,uid,data}=ctx;
  const row=sql(`SELECT t.*,p.author_id FROM board_polls t JOIN board_posts p ON p.id=t.post_id
    WHERE p.id=? AND p.conversation_id=?`).get(mid,cid);
  if(!row) notFound();
  if(close) {
    fields(data);
    if (uid!==row.author_id) throw new ApiError(403,'POLL_OWNER_REQUIRED','작성자만 투표를 마감할 수 있습니다.');
    if (!closed(row)) sql('UPDATE board_polls SET closed_at=?,revision=revision+1 WHERE post_id=?').run(Date.now(),mid);
  } else {
    if (closed(row)) throw new ApiError(409,'POLL_CLOSED','마감된 투표입니다.');
    const {picks}=fields(data,'picks');
    const size=JSON.parse(row.choices).length;
    if (!Array.isArray(picks) || picks.length>(row.multiple?size:1) || new Set(picks).size!==picks.length ||
        picks.some(i=>!Number.isInteger(i)||i<0||i>=size)) invalid('투표 항목을 확인하세요.');
    // Replace the entire ballot atomically. An empty selection withdraws it.
    sql('DELETE FROM board_votes WHERE post_id=? AND user_id=?').run(mid,uid);
    const insert=sql('INSERT INTO board_votes(post_id,user_id,choice) VALUES(?,?,?)');
    for(const pick of picks) insert.run(mid,uid,pick);
    sql('UPDATE board_polls SET revision=revision+1 WHERE post_id=?').run(mid);
  }
  return [200,pollsFor(ctx,mid,mid).get(mid)];
}
