import {boardRoute} from './node_board.mjs';
import {dispatch} from './node_dm.mjs';
import {fields,id,invalid,length,maxId,noteData,numberParam,options} from './node_inputs.mjs';
import {notFound,requireAccess,requireMember,transaction} from './node_store.mjs';
import {aiRoute,unreadToken} from './node_ai_routes.mjs';
import {channels} from './node_channels.mjs';
import {forViewer,getWorkspace,postWorkspace} from './node_workspace.mjs';
import {sendTextNote} from './node_files.mjs';

function history(ctx) {
  const params=options(ctx.query,['limit','before_id','after_id']);
  for(const key of Object.keys(params)) params[key]=numberParam(params[key],true);
  params.limit??=50;
  if(params.limit<1||params.limit>100||(params.before_id!==undefined&&params.after_id!==undefined)) invalid();
  const [status,page]=dispatch('history',{...ctx,...params});
  if(page.snapshot_bounds) {
    const {count,after,through}=page.snapshot_bounds;
    page.unread_snapshot={count,token:unreadToken(ctx,after,through)};
    delete page.snapshot_bounds;
  }
  return [status,page];
}

function media(ctx) {
  const {type='all',before}=options(ctx.query,['type','before']);
  if(!['all','file','image'].includes(type)) invalid();
  if(before && !/^[1-9]\d{0,17}:(?:-1|\d{1,6})$/.test(before)) invalid();
  const [mid,position]=before?before.split(':'):[maxId,1000000];
  return dispatch('media',{...ctx,kind:type,mid:BigInt(mid),position:Number(position)});
}

function writeChat(route,ctx) {
  const {data,wid,uid,mid}=ctx;
  switch(route) {
    case 'channels': {
      fields(data,...(data&&Object.hasOwn(data,'visibility')?['name','visibility']:['name']));
      const {name,visibility='private'}=data;
      if(typeof name!=='string'||!name.trim()||!['public','private'].includes(visibility)) invalid();
      return dispatch('createChannel',{...ctx,name:name.trim(),visibility});
    }
    case 'direct-conversations':
      return dispatch('openDirect',{...ctx,peer:id(fields(data,'peer_id').peer_id)});
    case 'conversations/#/read':
      return dispatch('markRead',{...ctx,mid:id(fields(data,'message_id').message_id)});
    case 'conversations/#/messages': {
      const {body,client_message_id:key}=fields(data,'body','client_message_id');
      if(typeof body!=='string'||!body.trim()||length(body)>4000||typeof key!=='string'||!key.trim()) invalid();
      return dispatch('send',{...ctx,body,key});
    }
    case 'notes':
      return transaction(true,()=>sendTextNote(wid,uid,noteData(data,uid,false)));
  }
  const match=/^conversations\/#\/(messages|replies)\/#\/(reply|thread-read|reaction|hide|delete|edit)$/.exec(route);
  if(!match) return;
  const [,entity,action]=match;
  if(['edit','hide','delete'].includes(action)) {
    fields(data,...(action==='edit'?['body']:[]));
    return dispatch('changeContent',{...ctx,id:mid,kind:entity==='messages'?'messages':'thread_replies',action,body:data.body??null});
  }
  if(entity==='replies' && action!=='reaction') notFound();
  fields(data,...{reply:['body','key'],'thread-read':['reply_id'],reaction:['emoji','enabled']}[action]);
  if(action==='thread-read') id(data.reply_id);
  return dispatch('thread',{...ctx,action:entity==='replies'?'reply-reaction':action});
}

export async function api(method,route,ctx) {
  requireMember(ctx.wid,ctx.uid);
  if(route.startsWith('conversations/#/')) requireAccess(ctx);
  if(route.startsWith('conversations/#/board')) return boardRoute(method,route,ctx);
  if(route.includes('/ai/')||route.startsWith('ai/')) {
    const result=await aiRoute(method,route,ctx);
    if(result) return result;
  }
  if(method==='GET') {
    switch(route) {
      case 'conversations/#/messages': return history(ctx);
      case 'conversations/#/media': return media(ctx);
      case 'conversations/#/activity': return dispatch('activity',ctx);
      case 'conversations/#/messages/#/thread': return dispatch('thread',ctx);
    }
  } else {
    const result=writeChat(route,ctx);
    if(result) return result;
  }
  return transaction(method==='POST',()=>forViewer(ctx.uid,()=>{
    const channel=channels(method,route,ctx);
    if(channel) return channel;
    const result=method==='GET'?getWorkspace(route,ctx):postWorkspace(route,ctx);
    if(result===undefined) notFound();
    return [200,result];
  }));
}
