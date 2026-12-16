import {sql,requireAccess,requireMember,notFound,ApiError} from './node_store.mjs';
import {fields,id,invalid,length,options} from './node_inputs.mjs';
import {admin} from './node_workspace.mjs';

function manager(ctx,removal=false) {
  const {wid,cid,uid}=ctx;
  requireAccess(ctx);
  if(sql(`SELECT 1 FROM personal_conversations WHERE conversation_id=?`).get(cid)) throw new ApiError(422,'PERSONAL_CONVERSATION','나와의 대화에는 멤버를 변경할 수 없습니다.');
  const channel=sql(`SELECT c.kind, m.role FROM conversations AS c
LEFT JOIN private_channel_members AS m
  ON m.conversation_id=c.id AND m.user_id=?
WHERE c.workspace_id=? AND c.id=?`).get(uid,wid,cid);
  if(channel.kind==='direct') notFound();
  if(channel.kind==='public_channel') throw new ApiError(422,removal?'REMOVAL_NOT_SUPPORTED':'INVITATION_NOT_SUPPORTED','비공개 채널에서만 멤버를 변경할 수 있습니다.');
  if(channel.role!=='manager'&&!admin(wid,uid)) throw new ApiError(403,'CHANNEL_MANAGER_REQUIRED','채널 관리자 권한이 필요합니다.');
}
export function channels(method,route,ctx) {
  const {wid,cid,uid,data,query}=ctx;
  if(method==='GET') {
    if(route==='invitations') {
      options(query,[]);
      return [200,{items:sql(`SELECT i.id, i.conversation_id, c.name, i.inviter_id, u.display_name,
       i.status, i.created_at
FROM channel_invitations AS i
JOIN conversations AS c ON c.workspace_id=i.workspace_id AND c.id=i.conversation_id
JOIN users AS u ON u.id=i.inviter_id
WHERE i.workspace_id=? AND i.invitee_id=? AND i.status='pending'
ORDER BY i.id DESC`).all(wid,uid).map(r=>({id:r.id,channel:{id:r.conversation_id,name:r.name},inviter:{id:r.inviter_id,display_name:r.display_name},status:r.status,created_at:r.created_at.replace(' ','T')+'Z'}))}];
    }
    if(route==='channels/#/removable-members') {
      options(query,[]); manager(ctx,true);
      return [200,{items:sql(`SELECT u.id, u.display_name
FROM private_channel_members AS m JOIN users AS u ON u.id=m.user_id
WHERE m.workspace_id=? AND m.conversation_id=? AND m.role='member'
ORDER BY u.display_name, u.id`).all(wid,cid)}];
    }
    return;
  }
  switch(route) {
    case 'personal-conversation': {
      fields(data);
      const prior=sql(`SELECT conversation_id FROM personal_conversations WHERE workspace_id=? AND user_id=?`).get(wid,uid);
      if(prior) return [200,{id:prior.conversation_id}];
      const row=sql(`INSERT INTO conversations(workspace_id, created_by, kind, name)
VALUES (?, ?, ?, ?) RETURNING id, kind, name`).get(wid,uid,'private_channel','나와의 대화');
      sql(`INSERT INTO personal_conversations VALUES(?,?,?)`).run(wid,uid,row.id);
      return [201,{id:row.id}];
    }
    case 'channels/#/my-name': {
      requireAccess(ctx);
      let {name}=fields(data,'name');
      if(typeof name!=='string'||length(name.trim())>80||/[\u0000-\u001f]/.test(name)) invalid('채널 이름을 확인하세요.');
      name=name.trim();
      const channel=sql(`SELECT kind,name FROM conversations WHERE workspace_id=? AND id=?`).get(wid,cid);
      if(channel.kind==='direct') notFound();
      if(!name||name===channel.name) {sql(`DELETE FROM channel_aliases WHERE conversation_id=? AND user_id=?`).run(cid,uid);name='';}
      else sql(`INSERT INTO channel_aliases(conversation_id,user_id,name) VALUES(?,?,?)
ON CONFLICT(conversation_id,user_id) DO UPDATE SET name=excluded.name`).run(cid,uid,name);
      return [200,{id:cid,name:name||channel.name,original_name:channel.name,personal_name:name}];
    }
    case 'channels/#/visibility': {
      const {visibility}=fields(data,'visibility');
      if(!['public','private'].includes(visibility)) invalid();
      requireAccess(ctx);
      if(sql(`SELECT 1 FROM personal_conversations WHERE conversation_id=?`).get(cid)) throw new ApiError(422,'PERSONAL_CONVERSATION','나와의 대화는 공개 범위를 변경할 수 없습니다.');
      const row=sql(`SELECT kind,created_by FROM conversations WHERE workspace_id=? AND id=?`).get(wid,cid);
      if(row.kind==='direct'||(row.created_by!==uid&&!sql(`SELECT 1 FROM channel_visibility_editors WHERE conversation_id=? AND user_id=?`).get(cid,uid)&&!admin(wid,uid))) throw new ApiError(403,'CHANNEL_OWNER_REQUIRED','공개 범위를 변경할 권한이 필요합니다.');
      const kind=visibility+'_channel';
      if(kind!==row.kind) {
        sql(`UPDATE conversations SET kind=? WHERE workspace_id=? AND id=?`).run(kind,wid,cid);
        if(visibility==='private') sql(`INSERT OR IGNORE INTO private_channel_members(workspace_id,conversation_id,user_id,role)
                        VALUES(?,?,?,'manager')`).run(wid,cid,row.created_by);
        else sql(`UPDATE channel_invitations SET status='revoked',resolved_at=CURRENT_TIMESTAMP
                        WHERE workspace_id=? AND conversation_id=? AND status='pending'`).run(wid,cid);
      }
      return [200,{}];
    }
    case 'channels/#/delete':
      fields(data); manager(ctx);
      sql(`UPDATE channel_invitations SET status='revoked',resolved_at=CURRENT_TIMESTAMP
                        WHERE workspace_id=? AND conversation_id=? AND status='pending'`).run(wid,cid); sql(`DELETE FROM channel_visibility_editors WHERE conversation_id=?`).run(cid); sql(`DELETE FROM private_channel_members WHERE workspace_id=? AND conversation_id=?`).run(wid,cid);
      return [200,{}];
    case 'channels/#/remove-member': {
      const member=id(fields(data,'member_id').member_id); manager(ctx,true);
      if(!sql(`DELETE FROM private_channel_members
WHERE workspace_id=? AND conversation_id=? AND user_id=? AND role='member'`).run(wid,cid,member).changes) notFound();
      return [200,{removed_id:member}];
    }
    case 'channels/#/invitations': {
      const invitee=id(fields(data,'invitee_id').invitee_id); manager(ctx); requireMember(wid,invitee);
      if(sql(`SELECT 1 FROM private_channel_members WHERE conversation_id=? AND user_id=?`).get(cid,invitee)) throw new ApiError(409,'ALREADY_CHANNEL_MEMBER','이미 채널 멤버입니다.');
      const prior=sql(`SELECT id, conversation_id, invitee_id, inviter_id, status FROM channel_invitations
WHERE workspace_id=? AND conversation_id=? AND invitee_id=? AND status='pending'`).get(wid,cid,invitee);
      return prior?[200,prior]:[201,sql(`INSERT INTO channel_invitations(workspace_id, conversation_id, inviter_id, invitee_id)
VALUES (?, ?, ?, ?) RETURNING id, conversation_id, invitee_id, inviter_id, status`).get(wid,cid,uid,invitee)];
    }
    case 'invitations/#/accept': {
      if(ctx.hasBody) invalid('수락 요청에는 본문을 보내지 마세요.');
      const row=sql(`UPDATE channel_invitations SET status='accepted', resolved_at=CURRENT_TIMESTAMP
WHERE workspace_id=? AND id=? AND invitee_id=? AND status='pending'
RETURNING id AS invitation_id, conversation_id, status`).get(wid,cid,uid);
      if(row) return [200,row];
      const prior=sql(`SELECT i.id AS invitation_id, i.conversation_id, i.status,
       EXISTS (SELECT 1 FROM private_channel_members AS m
               WHERE m.conversation_id=i.conversation_id
                 AND m.user_id=i.invitee_id) AS still_member
FROM channel_invitations AS i
WHERE i.workspace_id=? AND i.id=? AND i.invitee_id=?`).get(wid,cid,uid);
      if(!prior) notFound();
      if(prior.status!=='accepted'||!prior.still_member) throw new ApiError(409,'INVITATION_NO_LONGER_VALID','더 이상 수락할 수 없는 초대입니다.');
      return [200,{invitation_id:prior.invitation_id,conversation_id:prior.conversation_id,status:prior.status}];
    }
  }
}
