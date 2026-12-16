import { randomUUID } from 'node:crypto';
import { sql, notFound, ApiError } from './node_store.mjs';
import { fields, id, invalid, length, options } from './node_inputs.mjs';

// Called within the workspace transaction and the current viewer's visibility scope.
// Repeat the access check on reads and delivery as well as when creating a task.
const sources = `
  JOIN visible_messages m ON m.id=t.message_id AND m.workspace_id=t.workspace_id
  JOIN conversation_access a ON a.workspace_id=t.workspace_id
    AND a.conversation_id=m.conversation_id AND a.user_id=t.user_id
  LEFT JOIN visible_thread_replies r ON r.id=t.reply_id AND r.parent_id=m.id
  WHERE t.workspace_id=$wid AND t.user_id=$uid AND NOT m.removed
    AND (t.reply_id=0 OR (r.id IS NOT NULL AND NOT r.removed))`;
const visibleTasks = ' FROM message_tasks t ' + sources;
const due = visibleTasks + ' AND t.completed=0 AND t.remind_at <= $now';

export function taskStatus({wid,uid}) {
  return sql(`SELECT count(*) AS overdue, min(t.notified) AS notified` + due)
    .get({wid,uid,now:Date.now()});
}

export function listTasks({wid,uid,query}) {
  options(query,[]);
  return {items:sql(`SELECT t.revision,t.message_id,t.reply_id,t.title,t.remind_at,t.completed,m.conversation_id`
    + visibleTasks + ' ORDER BY t.completed,t.remind_at IS NULL,t.remind_at,t.id DESC').all({wid,uid})};
}

export function claimReminder({wid,uid},preferences) {
  const now=Date.now();
  if(preferences.mode==='off'||preferences.quiet_until>Math.floor(now/1000)) return {};
  // Two tabs can see the same badge. Only the first transaction claims the alert.
  const task=sql('SELECT t.id,t.title,t.message_id,t.reply_id,m.conversation_id'
    + due + ' AND t.notified=0 ORDER BY t.remind_at,t.id LIMIT 1').get({wid,uid,now});
  if(!task) return {};
  sql('UPDATE message_tasks SET notified=1 WHERE id=?').run(task.id);
  return {task};
}

export function writeTask(route,{wid,uid,data}) {
  const {revision}=fields(data,...(route==='tasks'
    ? ['revision','message_id','reply_id','title','remind_at'] : ['revision']));
  if(revision!==null && (typeof revision!=='string'||revision.length!==36)) invalid();
  const task=revision===null?null:sql('SELECT t.*'+visibleTasks+' AND t.revision=$revision').get({wid,uid,revision});
  if(revision!==null && !task) notFound();
  if(route==='tasks'){
    const mid=id(data.message_id), rid=data.reply_id===0?0n:id(data.reply_id);
    const {title,remind_at:at}=data;
    if(typeof title!=='string'||!title.trim()||title.includes('\0')||length(title)>160) invalid();
    if(at!==null && (!Number.isSafeInteger(at)||at>253402300799999||
        (at<=Date.now() && at!==task?.remind_at))) invalid('현재보다 늦은 시간을 선택하세요.');
    if(task){
      if(task.message_id!==mid||task.reply_id!==rid||task.completed) invalid();
      sql(`UPDATE message_tasks SET title=?,notified=CASE WHEN remind_at IS ? THEN notified ELSE 0 END,
        remind_at=?,revision=? WHERE id=?`).run(title.trim(),at,at,randomUUID(),task.id);
    }else{
      const source=sql(`SELECT 1 FROM (SELECT $wid AS workspace_id,$uid AS user_id,
        $mid AS message_id,$rid AS reply_id) t`+sources).get({wid,uid,mid,rid});
      if(!source) notFound();
      const inserted=sql(`INSERT INTO message_tasks(workspace_id,user_id,message_id,reply_id,title,remind_at,revision)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(workspace_id,user_id,message_id,reply_id) DO NOTHING`)
        .run(wid,uid,mid,rid,title.trim(),at,randomUUID());
      if(!inserted.changes) throw new ApiError(409,'TASK_EXISTS','이미 내 할 일에 있습니다.');
    }
  }else{
    if(!task) notFound();
    if(route==='tasks/remove') sql('DELETE FROM message_tasks WHERE id=?').run(task.id);
    else sql(`UPDATE message_tasks SET completed=1-completed,revision=?,
      remind_at=CASE WHEN completed=1 AND remind_at<=? THEN NULL ELSE remind_at END
      WHERE id=?`).run(randomUUID(),Date.now(),task.id);
  }
  return listTasks({wid,uid,query:[]});
}
