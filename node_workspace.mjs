import { db,sql,notFound,requireAccess,ApiError } from './node_store.mjs';
import { invalid,fields,length,id,maxId,options,numberParam } from './node_inputs.mjs';
import { taskStatus, listTasks, claimReminder, writeTask } from './node_tasks.mjs';

let viewer;
export function installViewer() {
  db.function('viewer_id',{useBigIntArguments:true},()=>viewer);
  for (const [table,columns] of [['messages','workspace_id,conversation_id,sender_id,client_message_id'],['thread_replies','parent_id,author_id,request_key']]) {
    db.exec(`CREATE TEMP VIEW IF NOT EXISTS visible_${table} AS
            SELECT t.id,t.created_at,${columns},
             CASE WHEN h.item_id IS NOT NULL THEN '나에게서 삭제한 메시지입니다.'
                  WHEN c.item_id IS NOT NULL AND c.body IS NULL THEN '삭제된 메시지입니다.'
                  ELSE coalesce(c.body,t.body) END AS body,
             (h.item_id IS NOT NULL OR (c.item_id IS NOT NULL AND c.body IS NULL)) AS removed,
             (h.item_id IS NOT NULL OR c.item_id IS NOT NULL) AS changed
            FROM ${table} t LEFT JOIN content_changes c ON c.kind='${table}' AND c.item_id=t.id
            LEFT JOIN hidden_content h ON h.kind='${table}' AND h.item_id=t.id AND h.user_id=viewer_id()`);
  }
}
// Only synchronous workspace queries use these connection-local projections.
export function forViewer(uid,work) {
  const previous=viewer;
  viewer=uid;
  try {return work();} finally {viewer=previous;}
}
export const admin=(wid,uid)=>!!sql(`SELECT 1 FROM workspace_admins a JOIN workspace_members m
        USING(workspace_id,user_id) WHERE workspace_id=? AND user_id=? AND m.status='active'`).get(wid,uid);
const count=(query,...args)=>Object.values(sql(query).get(...args))[0];
const unreadNotes=(wid,uid)=>count(`SELECT count(*) FROM unread_notes r JOIN notes n ON n.id=r.note_id
        WHERE r.recipient_id=? AND n.workspace_id=?`,uid,wid);
export function rooms({wid,uid}) {
  const supervisor=admin(wid,uid);
  const items=sql(`SELECT c.id, c.kind, c.name,alias.name AS personal_name,c.created_by,
       EXISTS(SELECT 1 FROM personal_conversations p WHERE p.conversation_id=c.id) AS is_personal,
       EXISTS(SELECT 1 FROM channel_visibility_editors e WHERE e.conversation_id=c.id AND e.user_id=a.user_id) AS editor, m.role, peer.id AS peer_id, peer.display_name,
       COALESCE(r.last_read_id, 0) AS last_read_id,
       (SELECT count(*) FROM conversation_access ca WHERE ca.conversation_id=c.id) AS member_count,
       (SELECT count(*) FROM messages AS msg WHERE msg.conversation_id=c.id
         AND msg.id>COALESCE(r.last_read_id, 0) AND msg.sender_id<>a.user_id) AS unread_count
FROM conversation_access AS a
JOIN conversations AS c ON c.workspace_id=a.workspace_id AND c.id=a.conversation_id
LEFT JOIN channel_aliases AS alias ON alias.conversation_id=c.id AND alias.user_id=a.user_id
LEFT JOIN private_channel_members AS m
  ON m.conversation_id=c.id AND m.user_id=a.user_id
LEFT JOIN conversation_reads AS r ON r.conversation_id=c.id AND r.user_id=a.user_id
LEFT JOIN users AS peer ON c.kind='direct' AND peer.id =
    CASE WHEN c.dm_user_low_id=a.user_id THEN c.dm_user_high_id ELSE c.dm_user_low_id END
WHERE a.workspace_id=? AND a.user_id=?
ORDER BY c.id`).all(wid,uid).map(row=>{
    const {id,kind,last_read_id,member_count,unread_count}=row;
    const item={id,kind,last_read_id,member_count,unread_count,is_personal:!!row.is_personal};
    if(kind==='direct') return {...item,peer:{id:row.peer_id,display_name:row.display_name}};
    return {...item,name:row.personal_name||row.name,original_name:row.name,personal_name:row.personal_name||'',
      can_change_visibility:!!(supervisor||row.editor||row.created_by===uid),
      my_role:supervisor&&kind==='private_channel'?'manager':row.role,visibility:kind==='private_channel'?'private':'public'};
  });
  return {items,latest_note:count(`SELECT coalesce(max(n.id),0) FROM notes n JOIN note_recipients r ON r.note_id=n.id WHERE n.workspace_id=? AND r.recipient_id=?`,wid,uid),unread_notes:unreadNotes(wid,uid)};
}
function prefs(uid) {
  const row=sql(`SELECT mode,quiet_until,sound FROM notification_preferences WHERE user_id=?`).get(uid) || {mode:'all',quiet_until:0,sound:0};
  return {...row,sound:!!row.sound,channels:Object.fromEntries(sql(`SELECT conversation_id,mode FROM channel_notifications WHERE user_id=?`).all(uid).map(r=>[r.conversation_id,r.mode]))};
}
const positions=[['대표이사'],['대표이사','실장']];
const departments=[...positions,...['경영지원팀','구매팀','브랜드운영팀','물류팀','해외영업1팀','해외영업2팀','해외영업3팀','폴란드지사','베트남지사','러시아지사'].map(n=>[...positions[1],n]),['관리계정']];
const profile=uid=>sql(`SELECT u.id,u.display_name,p.phone,p.email,p.job,p.department,p.portrait
                    FROM users u LEFT JOIN employee_profiles p ON p.user_id=u.id WHERE u.id=?`).get(uid);
const mentions=`SELECT n.id,n.parent_id,n.reply_id,m.conversation_id,u.display_name AS author
            FROM mentions n JOIN messages m ON m.id=n.parent_id
            JOIN conversation_access a ON a.conversation_id=m.conversation_id AND a.user_id=n.recipient
            LEFT JOIN thread_replies r ON r.id=n.reply_id JOIN users u ON u.id=coalesce(r.author_id,m.sender_id)
            WHERE a.workspace_id=? AND n.recipient=? AND n.seen=0 AND NOT EXISTS(
                SELECT 1 FROM hidden_content h WHERE h.user_id=n.recipient AND
                ((n.reply_id=0 AND h.kind='messages' AND h.item_id=m.id) OR
                 (h.kind='thread_replies' AND h.item_id=n.reply_id)))
            ORDER BY n.id DESC`;

export function getWorkspace(route,ctx) {
  const {uid,wid,cid,mid,query}=ctx;
  const now=Math.floor(Date.now()/1000);
  switch(route) {
    case 'directory':
      options(query,[]);
      return {company:'주식회사 아네시',positions,departments,me:uid,items:sql(`SELECT u.id,u.display_name,coalesce(e.department,'') AS department,
            coalesce(e.job,'') AS job,
            CASE WHEN EXISTS(SELECT 1 FROM member_presence p WHERE p.workspace_id=:wid AND p.user_id=u.id
                             AND p.last_seen>:online AND p.active=1) THEN 'online'
                 WHEN EXISTS(SELECT 1 FROM member_presence p WHERE p.workspace_id=:wid AND p.user_id=u.id
                             AND p.last_seen>:away) THEN 'away' ELSE 'offline' END AS presence
            FROM workspace_members m JOIN users u ON u.id=m.user_id
            LEFT JOIN employee_profiles e ON e.user_id=u.id
            WHERE m.workspace_id=:wid AND m.status='active' ORDER BY u.display_name,u.id`).all({wid,online:now-40,away:now-90})};
    case 'my-profile/details': return {...profile(uid),is_self:true};
    case 'conversations': options(query,[]); return rooms(ctx);
    case 'conversations/#/members/#': requireAccess({...ctx,uid:mid}); return {...profile(mid),is_self:uid===mid};
    case 'conversations/#/members': return {items:sql(`SELECT u.id,u.display_name, p.phone,p.email,p.job,p.department
FROM conversation_access a JOIN users u ON u.id=a.user_id
LEFT JOIN employee_profiles p ON p.user_id=u.id
WHERE a.workspace_id=? AND a.conversation_id=?
ORDER BY u.display_name,u.id`).all(wid,cid).map(r=>({...r,is_self:r.id===uid}))};
    case 'conversations/#/live': return {me:uid,members:sql(`SELECT u.id,u.display_name,coalesce(r.last_read_id,0) AS last_read_id,
       CASE WHEN EXISTS(SELECT 1 FROM member_presence p WHERE p.workspace_id=? AND p.user_id=u.id
                        AND p.last_seen>? AND p.active=1) THEN 'online'
            WHEN EXISTS(SELECT 1 FROM member_presence p WHERE p.workspace_id=? AND p.user_id=u.id
                        AND p.last_seen>?) THEN 'away' ELSE 'offline' END AS presence,
       EXISTS(SELECT 1 FROM member_presence p WHERE p.conversation_id=? AND p.user_id=u.id
              AND p.typing_until>? AND p.last_seen>? AND p.active=1) AS typing
FROM conversation_access a JOIN users u ON u.id=a.user_id
LEFT JOIN conversation_reads r ON r.conversation_id=a.conversation_id AND r.user_id=a.user_id
WHERE a.workspace_id=? AND a.conversation_id=? ORDER BY u.display_name,u.id`).all(wid,now-40,wid,now-90,cid,now,now-40,wid,cid)};
    case 'conversations/#/thread-counts': return Object.fromEntries(sql(`SELECT m.id,count(*) FROM messages m
                    JOIN thread_replies r ON r.parent_id=m.id WHERE m.conversation_id=? GROUP BY m.id`).all(cid).map(Object.values));
    case 'mentions': return {items:sql(mentions).all(wid,uid)};
    case 'unread-threads': return {items:sql(`SELECT m.id, m.conversation_id, substr(m.body,1,80) AS preview, count(*) AS unread
FROM conversation_access a
JOIN visible_messages m ON m.conversation_id=a.conversation_id
JOIN visible_thread_replies r ON r.parent_id=m.id
LEFT JOIN thread_reads t ON t.parent_id=m.id AND t.user_id=a.user_id
WHERE a.workspace_id=? AND a.user_id=? AND r.author_id<>a.user_id
  AND r.id>coalesce(t.last_reply_id,0)
  AND (m.sender_id=a.user_id OR EXISTS (
      SELECT 1 FROM thread_replies mine WHERE mine.parent_id=m.id
      AND mine.author_id=a.user_id AND mine.id<r.id))
GROUP BY m.id ORDER BY max(r.id) DESC`).all(wid,uid)};
    case 'tasks': return listTasks(ctx);
    case 'notification-preferences': return prefs(uid);
    case 'notifications': {
      const {after}=options(query,['after']);
      const latest=count(`SELECT coalesce(max(id),0) FROM messages WHERE workspace_id=?`,wid), preferences=prefs(uid);
      const {overdue,notified}=taskStatus(ctx);
      const alerts=overdue?{tasks:{overdue,pending:!notified}}:{};
      if(after===undefined) return {cursor:latest,items:[],preferences,tasks:alerts.tasks??{overdue:0,pending:false}};
      const cursor=numberParam(after,true);
      const rows=sql(`SELECT m.id,m.conversation_id,m.sender_id,u.display_name AS sender,m.body,
       coalesce(alias.name,c.name,u.display_name) AS room_name,
       coalesce(n.mode,?) AS mode,
       EXISTS(SELECT 1 FROM mentions t WHERE t.parent_id=m.id AND t.reply_id=0 AND t.recipient=?) AS mentioned
FROM visible_messages m JOIN conversation_access a
    ON a.conversation_id=m.conversation_id AND a.user_id=? AND a.workspace_id=?
JOIN conversations c ON c.id=m.conversation_id JOIN users u ON u.id=m.sender_id
LEFT JOIN channel_aliases alias ON alias.conversation_id=c.id AND alias.user_id=a.user_id
LEFT JOIN channel_notifications n ON n.conversation_id=c.id AND n.user_id=a.user_id
WHERE m.id>? AND NOT m.removed ORDER BY m.id LIMIT 100`).all(preferences.mode,uid,uid,wid,cursor);
      const items=preferences.mode==='off'||preferences.quiet_until>now?[]:rows.filter(r=>r.sender_id!==uid&&(r.mode==='all'||(r.mode==='mentions'&&r.mentioned))).map(r=>({...r,body:[...r.body].slice(0,160).join('')}));
      return {cursor:rows.length===100?rows.at(-1).id:latest>cursor?latest:cursor,items,preferences,...alerts};
    }
    case 'saved': case 'conversations/#/pins': {
      const saved=route==='saved',source=saved?'saved_messages mark':'pinned_messages mark',condition=saved?'mark.user_id=?':'m.conversation_id=?';
      return {items:sql(`SELECT m.id, m.conversation_id, m.body, m.created_at, u.display_name AS sender,
       c.kind, coalesce(alias.name, c.name, peer.display_name) AS conversation_name
FROM ${source} JOIN visible_messages m ON m.id=mark.message_id
JOIN conversation_access a ON a.conversation_id=m.conversation_id
JOIN conversations c ON c.id=m.conversation_id
LEFT JOIN channel_aliases alias ON alias.conversation_id=c.id AND alias.user_id=a.user_id
JOIN users u ON u.id=m.sender_id
LEFT JOIN users peer ON c.kind='direct' AND peer.id=CASE
    WHEN c.dm_user_low_id=a.user_id THEN c.dm_user_high_id ELSE c.dm_user_low_id END
WHERE a.workspace_id=? AND a.user_id=? AND ${condition} AND NOT m.removed
ORDER BY m.id DESC`).all(wid,uid,saved?uid:cid)};
    }
    case 'search': {
      const p=options(query,['q','before_id','cursor','conversation_id','mine']);
      const keyword=p.q?.trim(), mine=p.mine??'0';
      if(!keyword || length(keyword)>4000 || !['0','1'].includes(mine)) invalid('검색 조건을 확인하세요.');
      let stamp=null,entry_kind='',entry_id=0;
      if(p.cursor!==undefined) {
        const m=/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\|(message|reply)\|([1-9]\d*)$/.exec(p.cursor);
        if(!m||p.before_id!==undefined) invalid();
        [,stamp,entry_kind]=m; entry_id=numberParam(m[3]);
      }
      const rows=sql(`WITH permitted AS (
    SELECT c.id AS conversation_id,c.kind,coalesce(alias.name,c.name,peer.display_name) AS conversation_name
    FROM conversation_access a JOIN conversations c ON c.id=a.conversation_id
    LEFT JOIN channel_aliases alias ON alias.conversation_id=c.id AND alias.user_id=a.user_id
    LEFT JOIN users peer ON c.kind='direct' AND peer.id=CASE
        WHEN c.dm_user_low_id=a.user_id THEN c.dm_user_high_id ELSE c.dm_user_low_id END
    WHERE a.workspace_id=:wid AND a.user_id=:uid AND (:room IS NULL OR c.id=:room)
), entries AS (
    SELECT p.*,m.id,m.id AS parent_id,'message' AS entry_kind,m.body,m.created_at,m.sender_id
    FROM permitted p JOIN visible_messages m ON m.conversation_id=p.conversation_id
    WHERE NOT m.removed
    UNION ALL
    SELECT p.*,r.id,m.id,'reply',r.body,r.created_at,r.author_id
    FROM permitted p JOIN visible_messages m ON m.conversation_id=p.conversation_id
    JOIN visible_thread_replies r ON r.parent_id=m.id WHERE NOT r.removed
)
SELECT e.*,u.display_name AS sender FROM entries e JOIN users u ON u.id=e.sender_id
WHERE (:mine='0' OR e.sender_id=:uid) AND instr(lower(e.body),lower(:keyword))>0
  AND (:before IS NULL OR e.parent_id<:before)
  AND (:stamp IS NULL OR (e.created_at,e.entry_kind,e.id)<(:stamp,:entry_kind,:entry_id))
ORDER BY e.created_at DESC,e.entry_kind DESC,e.id DESC LIMIT 31`).all({wid,uid,room:p.conversation_id===undefined?null:numberParam(p.conversation_id),mine,keyword,before:p.before_id===undefined?null:numberParam(p.before_id),stamp,entry_kind,entry_id});
      const items=rows.slice(0,30),last=items.at(-1);
      return {items,has_more:rows.length>30,next_cursor:rows.length>30?[last.created_at,last.entry_kind,last.id].join('|'):null};
    }
    case 'notes/inbox': case 'notes/sent': {
      const {before}=options(query,['before']);
      const scope=route==='notes/sent'?'n.sender_id=?':'EXISTS(SELECT 1 FROM note_recipients r WHERE r.note_id=n.id AND r.recipient_id=?)';
      const rows=sql(`SELECT n.id,n.body,n.created_at,n.sender_id,u.display_name AS sender,
            EXISTS(SELECT 1 FROM unread_notes ur WHERE ur.recipient_id=? AND ur.note_id=n.id) AS unread
            FROM notes n JOIN users u ON u.id=n.sender_id
            WHERE n.workspace_id=? AND ${scope} AND n.id<? ORDER BY n.id DESC LIMIT 31`).all(uid,wid,uid,before===undefined?maxId:numberParam(before));
      const items=rows.slice(0,30);
      for(const item of items) {
        item.files=sql('SELECT id,filename AS name,length(content) AS size FROM note_files WHERE note_id=? ORDER BY id').all(item.id);
        item.recipients=sql('SELECT u.display_name FROM note_recipients r JOIN users u ON u.id=r.recipient_id WHERE r.note_id=? ORDER BY u.display_name,u.id').all(item.id).map(r=>r.display_name);
      }
      return {items,next:rows.length>30?items.at(-1).id:null};
    }
    default: return undefined;
  }
}

export function postWorkspace(route,ctx) {
  const {uid,wid,cid,mid,data}=ctx;
  const now=Math.floor(Date.now()/1000);
  switch(route) {
    case 'tasks/notify':
      fields(data);
      return claimReminder(ctx,prefs(uid));
    case 'tasks':
    case 'tasks/toggle':
    case 'tasks/remove': return writeTask(route,ctx);
    case 'my-profile': case 'my-profile/details': {
      const detailed=route.endsWith('/details');
      const limits=detailed?{display_name:32,department:100,job:100,email:254,phone:40,portrait:50000}:{phone:40,email:254,job:100};
      fields(data,...Object.keys(limits));
      const values={};
      for(const [k,max] of Object.entries(limits)) {
        if(typeof data[k]!=='string'||length(data[k])>max) invalid('프로필 입력값을 확인하세요.');
        values[k]=data[k].trim();
      }
      if(detailed) {
        if(!values.display_name || (values.portrait&&!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(values.portrait))) invalid();
        if(sql(`SELECT 1 FROM users WHERE id<>? AND (display_name=? OR login_id=?)`).get(uid,values.display_name,values.display_name)) invalid('이미 사용 중인 이름입니다.');
        sql(`UPDATE users SET display_name=? WHERE id=?`).run(values.display_name,uid);
        sql(`INSERT INTO employee_profiles(user_id,department,job,email,phone,portrait)
                VALUES(:uid,:department,:job,:email,:phone,:portrait) ON CONFLICT(user_id) DO UPDATE SET
                department=excluded.department,job=excluded.job,email=excluded.email,phone=excluded.phone,portrait=excluded.portrait`).run({
                  uid,department:values.department,job:values.job,email:values.email,phone:values.phone,portrait:values.portrait});
      } else sql(`INSERT INTO employee_profiles(user_id,phone,email,job) VALUES(?,?,?,?)
                ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone,email=excluded.email,job=excluded.job`).run(uid,values.phone,values.email,values.job);
      return {};
    }
    case 'notification-preferences': {
      const {mode,quiet_until,sound}=fields(data,'mode','quiet_until','sound');
      if(!['all','mentions','off'].includes(mode)||!Number.isSafeInteger(quiet_until)||quiet_until<0||quiet_until>now+604800||typeof sound!=='boolean') invalid();
      sql(`INSERT INTO notification_preferences VALUES(?,?,?,?) ON CONFLICT(user_id)
                DO UPDATE SET mode=excluded.mode,quiet_until=excluded.quiet_until,sound=excluded.sound`).run(uid,mode,quiet_until,Number(sound)); return prefs(uid);
    }
    case 'conversations/#/notifications': {
      const {mode}=fields(data,'mode');
      if(!['inherit','all','mentions','off'].includes(mode)) invalid();
      if(mode==='inherit') sql(`DELETE FROM channel_notifications WHERE conversation_id=? AND user_id=?`).run(cid,uid);
      else sql(`INSERT INTO channel_notifications VALUES(?,?,?)
                    ON CONFLICT(conversation_id,user_id) DO UPDATE SET mode=excluded.mode`).run(cid,uid,mode);
      return prefs(uid);
    }
    case 'presence': {
      const p=fields(data,'client_id','conversation_id','active','typing');
      if(typeof p.client_id!=='string'||!/^[a-zA-Z0-9-]{16,64}$/.test(p.client_id)||typeof p.active!=='boolean'||typeof p.typing!=='boolean') invalid();
      if(p.conversation_id!==null) requireAccess({...ctx,cid:id(p.conversation_id)});
      sql(`DELETE FROM member_presence WHERE last_seen<?`).run(now-86400);
      sql(`INSERT INTO member_presence VALUES(?,?,?,?,?,?,?)
                ON CONFLICT(workspace_id,user_id,client_id) DO UPDATE SET
                last_seen=excluded.last_seen,active=excluded.active,
                conversation_id=excluded.conversation_id,typing_until=excluded.typing_until`).run(wid,uid,p.client_id,now,Number(p.active),p.conversation_id,p.conversation_id&&p.typing&&p.active?now+6:0);
      return {};
    }
    case 'mentions/read-all': {
      const through=id(fields(data,'through').through);
      sql('UPDATE mentions SET seen=1 WHERE id<=? AND id IN (SELECT id FROM ('+mentions+'))').run(through,wid,uid);
      return {};
    }
    case 'mentions/#/read': {
      const row=sql(`SELECT m.conversation_id FROM mentions n JOIN messages m ON m.id=n.parent_id
                WHERE n.id=? AND n.recipient=?`).get(cid,uid);
      if(!row) notFound();
      requireAccess({...ctx,cid:row.conversation_id}); sql(`UPDATE mentions SET seen=1 WHERE id=? AND recipient=?`).run(cid,uid); return {};
    }
    case 'notes/#/read':
      if(!sql(`SELECT 1 FROM note_recipients r JOIN notes n ON n.id=r.note_id
                WHERE n.workspace_id=? AND r.note_id=? AND r.recipient_id=?`).get(wid,cid,uid)) notFound();
      sql(`DELETE FROM unread_notes WHERE recipient_id=? AND note_id=?`).run(uid,cid); return {unread_notes:unreadNotes(wid,uid)};
    case 'conversations/#/messages/#/saved': case 'conversations/#/messages/#/pins': {
      const {enabled}=fields(data,'enabled');
      if(typeof enabled!=='boolean') invalid();
      if(!sql(`SELECT 1 FROM messages WHERE id=? AND conversation_id=?`).get(mid,cid)) notFound();
      if(route.endsWith('/saved')) sql(enabled?'INSERT OR IGNORE INTO saved_messages VALUES(?,?)':'DELETE FROM saved_messages WHERE user_id=? AND message_id=?').run(uid,mid);
      else sql(enabled?'INSERT OR IGNORE INTO pinned_messages VALUES(?)':'DELETE FROM pinned_messages WHERE message_id=?').run(mid);
      return {enabled};
    }
    default: return undefined;
  }
}
