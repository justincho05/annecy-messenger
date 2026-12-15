/* Additional messenger controls share the existing authenticated API and room list. */
(() => {
 if(isMailWindow || composeWindow)return;
 const style=make('style');style.textContent=`
 .featureNav{display:block;color:white;text-align:left;padding:8px 13px;border-radius:6px}
 .featureNav:hover{background:#ffffff12}.featureTools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex-shrink:0;padding:8px clamp(18px,4vw,60px);border-bottom:1px solid #dbe4ef}
 .featureTools button{padding:5px 10px;border-radius:6px;background:#eaf2fc;color:#174d88;font-size:13px}
 #liveSummary,#typingSummary{font-size:13px;color:#52677e;margin:5px 0;min-height:1.5em}
 .messageMeta{display:flex;flex:none;flex-direction:column;align-items:flex-start;justify-content:flex-end;gap:2px}
 .readReceipt{display:block;color:#a66d00;font-size:12px;line-height:1.2;font-weight:600;font-variant-numeric:tabular-nums}
 .readReceipt[hidden]{display:none}.attachmentBatch .messageMeta{align-items:flex-end;margin-top:3px}
 .featureDialog{width:min(560px,94vw);max-height:86dvh;overflow:auto}.featureDialog h2{margin-top:0}
 .featureDialog p,.featureDialog small{overflow-wrap:anywhere}.featureDialog form{padding:0}
 .featureDialog button{padding:6px 10px;border-radius:6px}.featureDialog .controls{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
 .featureDialog .controls button,.featureDialog [type=submit]{background:#175bae;color:white}
 .featureDialog [aria-pressed=true]{background:#d5e8ff}.featureDialog input[type=checkbox]{width:auto}
 .mediaGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
 .mediaCard{border:1px solid #dbe4ef;border-radius:8px;padding:10px;min-width:0;overflow-wrap:anywhere}
 .mediaCard img{display:block;width:100%;height:130px;object-fit:contain;background:#f5f7fb;margin-bottom:8px}
 .mediaCard small,.mediaCard a{display:block}.mediaCard a{color:#175bae}.mediaCard button{font-size:12px;text-decoration:underline}
 .presenceRow{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid #dbe4ef}
 .presenceRow [data-state=online]{color:#18723a}#updateBanner{position:fixed;left:12px;right:12px;bottom:12px;z-index:1500;padding:14px;border:1px solid #a8cafa;background:#eef6ff;border-radius:9px;box-shadow:0 3px 15px #0002}
 #updateBanner button{background:#175bae;color:white;border-radius:6px;margin-left:12px;padding:6px 10px}
 #generalToasts{position:fixed;right:18px;top:18px;z-index:1200;width:min(340px,90vw)}
 #generalToasts .notice{background:white;border:1px solid #adc6e3;border-radius:9px;padding:10px;margin-bottom:8px;box-shadow:0 3px 12px #0002;display:flex}
 #generalToasts .notice>button:first-child{text-align:left;flex:1;min-width:0}#generalToasts small{display:block;color:#52677e;overflow-wrap:anywhere}
 `;document.head.append(style);
 const noticeHolder=make('div');noticeHolder.id='generalToasts';noticeHolder.setAttribute('aria-live','polite');document.body.append(noticeHolder);
 function navButton(text){const b=make('button');b.className='featureNav';b.type='button';setControlIcon(b,text===uiText("알림 설정")?'settings':'note',text,true);$('.workspaceNav').insertBefore(b,$('#openSearch'));return b}
 function dialog(title){const d=make('dialog');d.className='featureDialog';const h=make('h2');h.textContent=title;h.id='feature-dialog-'+document.querySelectorAll('dialog').length;d.setAttribute('aria-labelledby',h.id);d.append(h);document.body.append(d);return d}
 function button(text,run){const b=make('button');b.type='button';if(text===uiText("닫기")||text==='×')setControlIcon(b,'close',uiText("닫기"));else b.textContent=text;b.onclick=run;return b}
 function label(text,input){const l=make('label');l.append(text,input);return l}
 function select(items){const s=make('select');for(const [value,text] of items)s.add(new Option(text,value));return s}
 const modes=[['all',uiText("모든 새 메시지")],['mentions',uiText("멘션만")],['off',uiText("알림 끄기")]];
 let owner='',generation=0,prefs=null,notificationCursor=null,roomLive=null,lastRoom=null,lastHeartbeat=0,lastInput=0,lastVersion=0,working=false;
 let preferenceRevision=0,preferenceBusy=false;
 const desktopNotices=new Set();
 const client=Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
 let audio=null;
 function prepareSound(){try{audio??=new (window.AudioContext||window.webkitAudioContext)();audio.resume().catch(()=>{})}catch{}}
 function beep(){if(!prefs?.sound||!audio||audio.state!=='running')return;try{const o=audio.createOscillator(),g=audio.createGain();o.connect(g);g.connect(audio.destination);o.frequency.value=660;g.gain.setValueAtTime(.035,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.15);o.start();o.stop(audio.currentTime+.16)}catch{}}
 function allowed(cid,mention=false){if(!prefs||prefs.mode==='off'||prefs.quiet_until>Date.now()/1000)return false;const mode=prefs.channels[String(cid)]||prefs.mode;return mode==='all'||(mode==='mentions'&&mention)}
 function showNotice(text,body,key,open){
   const account=owner,card=make('div'),go=button(text,()=>{card.remove();if(owner===account)open()}),detail=make('small');
   card.className='notice';detail.textContent=body;go.append(detail);card.append(go,button('×',()=>card.remove()));noticeHolder.append(card);
   while(noticeHolder.childElementCount>3)noticeHolder.firstElementChild.remove();setTimeout(()=>card.remove(),10000);beep();
   if(document.hidden&&'Notification'in window&&Notification.permission==='granted')try{const n=new Notification(text,{body,tag:key});desktopNotices.add(n);n.onclick=()=>{window.focus();if(owner===account)open();n.close();desktopNotices.delete(n)};setTimeout(()=>{n.close();desktopNotices.delete(n)},10000)}catch{}
 }
 window.messengerMention=(item,room)=>{
   // New top-level messages are covered by the notification feed, avoiding duplicate alerts.
   if(!item.reply_id||!allowed(room.id,true))return;
   showNotice(uiText("나를 부른 답장 · {0}", title(room)),uiText("{0}님이 나를 불렀습니다.", item.author),'reply-'+item.reply_id,()=>openMention(item))
 };
 const settings=dialog(uiText("설정")),settingsForm=make('form'),mode=select(modes),sound=make('input'),quiet=select([['keep',uiText("현재 설정 유지")],['0',uiText("방해 금지 해제")],['3600',uiText("1시간 동안 끄기")],['28800',uiText("8시간 동안 끄기")]]);
 settings.id='notificationSettings';sound.type='checkbox';const quietState=make('p'),permissionState=make('p'),settingsStatus=make('p');settingsStatus.setAttribute('role','status');
 const permission=button(uiText("컴퓨터 알림 켜기"),async()=>{try{prepareSound();if(!('Notification'in window)||!window.isSecureContext)throw Error(uiText("컴퓨터 알림은 보안 접속(HTTPS)에서 켤 수 있어요. 화면 안 알림은 계속 사용할 수 있습니다."));await Notification.requestPermission();renderPermission()}catch(e){settingsStatus.textContent=e.message}});
 function renderPermission(){permissionState.textContent=!('Notification'in window)?uiText("이 브라우저에서는 컴퓨터 알림을 지원하지 않습니다."):Notification.permission==='granted'?uiText("컴퓨터 알림이 켜져 있습니다."):Notification.permission==='denied'?uiText("브라우저의 사이트 설정에서 알림을 허용해 주세요."):uiText("컴퓨터 알림을 켜면 다른 화면을 보고 있을 때도 알려드립니다.")}
 const hint=make('small');hint.textContent=uiText("메신저를 열어 둔 동안 알림을 받을 수 있습니다. 방해 금지는 모든 채널 알림을 잠시 끕니다.");
 const settingControls=make('div');settingControls.className='controls';const saveSettings=make('button');saveSettings.type='submit';saveSettings.textContent=uiText("저장");settingControls.append(saveSettings,button(uiText("닫기"),()=>settings.close()));
 settingsForm.append(label(uiText("기본 알림"),mode),label(uiText("알림 소리"),sound),label(uiText("방해 금지"),quiet),quietState,permission,permissionState,hint,settingControls,settingsStatus);settings.append(settingsForm);
 const notificationSettingsButton=navButton(uiText("알림 설정"));notificationSettingsButton.id="openNotificationSettings";notificationSettingsButton.onclick=async()=>{settingsStatus.textContent=uiText("불러오는 중…");settings.showModal();try{const account=loginName,revision=preferenceRevision,value=await api(base+'/notification-preferences');if(account!==loginName||revision!==preferenceRevision)return;acceptPreferences(value);mode.value=prefs.mode;sound.checked=prefs.sound;quiet.value='keep';quietState.textContent=prefs.quiet_until>Date.now()/1000?uiText("{0}까지 방해 금지", new Date(prefs.quiet_until*1000).toLocaleString(uiLocale)):uiText("방해 금지가 꺼져 있습니다.");renderPermission();settingsStatus.textContent=''}catch(e){settingsStatus.textContent=e.message}};
 settingsForm.onsubmit=async e=>{e.preventDefault();if(preferenceBusy)return;try{if(sound.checked)prepareSound();const value=await writePreferences('/notification-preferences',{mode:mode.value,sound:sound.checked,quiet_until:quiet.value==='keep'?(prefs?.quiet_until||0):Number(quiet.value)?Math.floor(Date.now()/1000)+Number(quiet.value):0});if(!value)return;settings.close();$('#status').textContent=uiText("알림 설정을 저장했습니다.")}catch(err){settingsStatus.textContent=err.message}};
 const selfButton=navButton(uiText("나와의 대화"));selfButton.onclick=async()=>{selfButton.disabled=true;const account=loginName;try{const r=await api(base+'/personal-conversation','POST',{});if(account!==loginName)return;await reloadLists();selectRoom(r.id)}catch(e){$('#status').textContent=e.message}finally{selfButton.disabled=false}};
 const toolbar=make('div');toolbar.className='featureTools';$('.top').after(toolbar);
 const mediaButton=button(uiText("사진 및 파일"),()=>openMediaList()),channelNotice=button(uiText("이 대화 알림"),()=>openChannelNotifications()),peopleButton=button(uiText("멤버 상태"),()=>{renderPeople();peopleDialog.showModal()});toolbar.append(mediaButton,channelNotice,peopleButton);
 mediaButton.id='openConversationMedia';channelNotice.id='openConversationNotifications';peopleButton.id='openConversationPresence';
 setControlIcon(mediaButton,'image',uiText("사진 및 파일"));setControlIcon(channelNotice,'bell',uiText("이 대화 알림 설정"));setControlIcon(peopleButton,'users',uiText("멤버 상태"));
 const liveSummary=make('p'),typingSummary=make('p');liveSummary.id='liveSummary';typingSummary.id='typingSummary';typingSummary.setAttribute('aria-live','polite');toolbar.append(liveSummary);compose.before(typingSummary);
 const peopleDialog=dialog(uiText("멤버 상태")),peopleList=make('div');peopleDialog.id='presenceDialog';peopleDialog.append(peopleList,button(uiText("닫기"),()=>peopleDialog.close()));
 function renderPeople(){peopleList.replaceChildren();for(const p of roomLive?.members||[]){const row=make('div'),name=make('span'),state=make('span');row.className='presenceRow';name.textContent=p.display_name+(p.id===roomLive.me?uiText(" (나)"):'');state.dataset.state=p.presence;state.textContent={online:uiText("● 온라인"),away:uiText("자리 비움"),offline:uiText("오프라인")}[p.presence];row.append(name,state);peopleList.append(row)}}
 function renderLive(data){
   roomLive=data;const others=data.members.filter(p=>p.id!==data.me),typing=others.filter(p=>p.typing),room=rooms.find(r=>r.id===current);
   liveSummary.textContent=room?.is_personal?uiText("나만 볼 수 있는 메모와 파일 보관함입니다."):uiText("현재 접속 {0}명 · 전체 {1}명", data.members.filter(p=>p.presence==='online').length, data.members.length);
   typingSummary.textContent=typing.length?uiText("{0}{1}님이 입력 중…", typing.slice(0,2).map(p=>p.display_name).join(', '), typing.length>2?uiText(" 외 {0}명", typing.length-2):''):'';
   for(const article of $('#messages').querySelectorAll('article[data-sender-id]')){
     const id=Number(article.id.slice(8)),sender=Number(article.dataset.senderId),unread=data.members.filter(p=>p.id!==sender&&p.last_read_id<id).length;let mark=article.querySelector('.readReceipt');
     if(!mark){
       const meta=make('span'),line=article.querySelector('.bubbleLine');meta.className='messageMeta';
       mark=make('small');mark.className='readReceipt';meta.append(mark);
       if(line){const time=line.querySelector('time');time.before(meta);meta.append(time)}
       else article.querySelector('div').append(meta);
     }
     mark.hidden=!unread;mark.textContent=unread?String(unread):'';
     mark.title=uiText("아직 읽지 않은 사람 {0}명", unread);mark.setAttribute('aria-label',mark.title)
   }
   if(peopleDialog.open)renderPeople()
 }
 const channelDialog=dialog(uiText("이 대화 알림")),channelMode=select([['inherit',uiText("기본 알림 설정 따르기")],...modes]),channelStatus=make('p');let notifyRoom=null;channelDialog.id='conversationNotifications';
 const channelSave=button(uiText("저장"),async()=>{if(!notifyRoom||preferenceBusy)return;try{const p=await writePreferences('/conversations/'+notifyRoom+'/notifications',{mode:channelMode.value});if(!p)return;channelDialog.close();$('#status').textContent=uiText("이 대화의 알림 설정을 저장했습니다.")}catch(e){channelStatus.textContent=e.message}});
  const channelControls=make('div');channelControls.className='controls';channelControls.append(channelSave,button(uiText("닫기"),()=>channelDialog.close()));
  channelDialog.append(label(uiText("알림 받기"),channelMode),channelStatus,channelControls);
 async function openChannelNotifications(){notifyRoom=current;channelStatus.textContent='';channelMode.value=prefs?.channels[String(current)]||'inherit';channelDialog.showModal()}
 const mediaDialog=dialog(uiText("사진 및 파일")),filters=make('div'),grid=make('div'),mediaStatus=make('p');mediaDialog.id='sharedMedia';filters.className='controls';grid.className='mediaGrid';mediaStatus.setAttribute('role','status');
 let mediaRoom=null,mediaType='all',mediaNext=null,mediaGeneration=0;
 for(const [value,text]of [['all',uiText("전체")],['image',uiText("사진")],['file',uiText("파일")]]){const b=button(text,()=>{mediaType=value;loadMedia(false)});b.dataset.kind=value;filters.append(b)}
 const mediaMore=button(uiText("더 보기"),()=>loadMedia(true));mediaMore.hidden=true;mediaDialog.append(filters,mediaStatus,grid,mediaMore,button(uiText("닫기"),()=>mediaDialog.close()));mediaDialog.onclose=()=>{mediaGeneration++};
 function openMediaList(){mediaRoom=current;mediaType='all';mediaDialog.showModal();loadMedia(false)}
 async function loadMedia(more){const serial=++mediaGeneration,account=loginName,cid=mediaRoom;mediaMore.disabled=true;mediaStatus.textContent=uiText("불러오는 중…");if(!more){grid.replaceChildren();mediaNext=null}for(const b of filters.children)b.setAttribute('aria-pressed',String(b.dataset.kind===mediaType));
   try{const q=new URLSearchParams({type:mediaType});if(more&&mediaNext)q.set('before',mediaNext);const page=await api(base+'/conversations/'+cid+'/media?'+q);if(serial!==mediaGeneration||account!==loginName)return;
     for(const f of page.items){const card=make('div');card.className='mediaCard';if(f.media_type.startsWith('image/')){const img=make('img');img.loading='lazy';img.src=f.url;img.alt=f.filename;card.append(img)}const link=make('a');link.href=f.url+'?download';link.download=f.filename;link.textContent=f.filename;const meta=make('small');meta.textContent=f.sender+' · '+Math.max(1,Math.round(f.size/1024))+' KB';card.append(link,meta,button(uiText("대화에서 보기"),()=>{mediaDialog.close();selectRoom(cid,f.message_id)}));grid.append(card)}
     mediaNext=page.next;mediaMore.hidden=!mediaNext;mediaStatus.textContent=grid.childElementCount?'':uiText("이 대화에 공유된 파일이 없습니다.")
   }catch(e){if(serial===mediaGeneration)mediaStatus.textContent=e.message}finally{if(serial===mediaGeneration)mediaMore.disabled=false}
 }
 const update=make('div'),updateText=make('span');update.id='updateBanner';update.hidden=true;update.setAttribute('role','status');
 const reload=button(uiText("새로고침"),()=>{if(field.value.trim()||document.querySelector('dialog[open]')){if(!confirm(uiText("작성 중인 내용이나 열린 창을 확인해 주세요. 지금 새로고침할까요?")))return}location.reload()});update.append(updateText,reload);document.body.append(update);
 const loadedVersion=document.querySelector('meta[name=app-version]')?.content;
 async function checkVersion(){try{const v=await api('/app-version');update.hidden=!(v.restart_required||v.running!==loadedVersion);reload.hidden=v.restart_required;updateText.textContent=v.restart_required?uiText("새 버전이 준비됐습니다. 서버를 실행하는 담당자가 메신저를 다시 실행하면 적용됩니다."):uiText("메신저가 업데이트됐습니다. 새로고침하면 새 기능을 사용할 수 있어요.")}catch(e){if(e.status===404){update.hidden=false;reload.hidden=true;updateText.textContent=uiText("새 화면을 사용하려면 서버를 실행하는 담당자가 메신저를 다시 실행해 주세요.")}}}
 async function heartbeat(){if(!user)return;const account=loginName;lastHeartbeat=Date.now();try{await api(base+'/presence','POST',{client_id:client,conversation_id:current,active:!document.hidden&&document.hasFocus(),typing:Date.now()-lastInput<4000&&Boolean(field.value.trim())})}catch(e){if(account===loginName&&e.status===404)lastHeartbeat=Date.now()}}
 field.addEventListener('input',()=>{lastInput=Date.now();if(Date.now()-lastHeartbeat>2000)heartbeat()});
 compose.addEventListener('submit',()=>{lastInput=0;heartbeat()});
 document.addEventListener('visibilitychange',()=>{heartbeat();checkVersion()});window.addEventListener('focus',()=>{heartbeat();tick()});window.addEventListener('blur',()=>heartbeat());
 const notificationBar=make('div'),master=button('',toggleAll),roomBell=button('',()=>toggleRoom(current)),roomHeading=make('div');
 notificationBar.id='notificationMaster';master.id='toggleAllNotifications';master.setAttribute('role','switch');
 setControlIcon(notificationSettingsButton,'settings',uiText("설정"),true);notificationBar.append(master,notificationSettingsButton);$('aside .self').before(notificationBar);
 roomBell.id='toggleRoomNotifications';roomHeading.className='roomTitleGroup';$('#title').before(roomHeading);roomHeading.append($('#title'),roomBell);
 function enabled(){return Boolean(prefs&&prefs.mode!=='off'&&prefs.quiet_until<=Date.now()/1000)}
 function remembered(key,value){const storage='sai:notification-resume:'+base+':'+loginName+':'+key;try{if(value!==undefined)localStorage.setItem(storage,value);return localStorage.getItem(storage)}catch{return null}}
 function acceptPreferences(value){
   prefs=value;if(prefs.mode!=='off')remembered('global',prefs.mode);
   if(!enabled()){noticeHolder.replaceChildren();for(const n of desktopNotices)n.close();desktopNotices.clear();incomingQueue.length=0;if(incoming.open)incoming.close()}
   renderNotificationControls();
 }
 async function writePreferences(path,data){
   if(preferenceBusy)return null;
   const account=loginName,gen=generation;preferenceBusy=true;preferenceRevision++;renderNotificationControls();
   try{const value=await api(base+path,'POST',data);if(account!==loginName||gen!==generation)return null;acceptPreferences(value);return value}
   finally{if(account===loginName&&gen===generation){preferenceBusy=false;preferenceRevision++;renderNotificationControls()}}
 }
 async function toggleAll(){
   if(!prefs||preferenceBusy)return;
   const resume=!enabled(),previous=remembered('global'),next=resume?(prefs.mode==='off'?(previous==='mentions'?'mentions':'all'):prefs.mode):'off';
   try{const value=await writePreferences('/notification-preferences',{mode:next,sound:prefs.sound,quiet_until:resume?0:prefs.quiet_until});if(value)$('#status').textContent=resume?uiText("전체 알림을 켰습니다. 방별 설정은 유지됩니다."):uiText("전체 알림을 껐습니다. 메시지는 계속 받을 수 있습니다.")}
   catch(e){$('#status').textContent=e.message}
 }
 async function toggleRoom(cid){
   if(!prefs||!cid||preferenceBusy||!enabled()||!rooms.some(r=>r.id===cid&&!r.is_personal))return;
   const previous=prefs.channels[String(cid)]||'inherit',muted=previous==='off';
   if(!muted)remembered('room-'+cid,previous);
   const saved=remembered('room-'+cid),next=muted?(['all','mentions','inherit'].includes(saved)?saved:'inherit'):'off';
   try{const value=await writePreferences('/conversations/'+cid+'/notifications',{mode:next});if(value)$('#status').textContent=muted?uiText("이 대화의 알림을 켰습니다."):uiText("이 대화의 알림을 껐습니다.")}
   catch(e){$('#status').textContent=e.message}
 }
 function renderNotificationControls(){
   const on=enabled(),room=rooms.find(r=>r.id===current),roomMode=prefs?.channels[String(current)]||prefs?.mode,roomOn=on&&roomMode!=='off';
   const masterLabel=on?uiText("전체 알림 끄기"):uiText("전체 알림 켜기");
   setControlIcon(master,'bell',masterLabel,uiText("전체 알림"));master.classList.toggle('notificationMuted',!on);master.setAttribute('aria-checked',String(on));master.disabled=!user||!prefs||preferenceBusy;
   const state=make('span');state.className='notificationSwitch';state.setAttribute('aria-hidden','true');master.append(state);
   setControlIcon(roomBell,'bell',!on?uiText("전체 알림을 켜면 방별 알림을 변경할 수 있습니다."):roomOn?uiText("{0} 알림 끄기",room?title(room):''):uiText("{0} 알림 켜기",room?title(room):''));
   roomBell.classList.toggle('notificationMuted',!roomOn);roomBell.setAttribute('aria-pressed',String(roomOn));roomBell.hidden=!room||room.is_personal;roomBell.disabled=!prefs||preferenceBusy||!on;
   roomBell.dataset.mode=roomMode||'all';saveSettings.disabled=channelSave.disabled=notificationSettingsButton.disabled=preferenceBusy;
   for(const row of document.querySelectorAll('.row[data-room-id]')){
     const cid=Number(row.dataset.roomId),entry=rooms.find(r=>r.id===cid);if(!entry||entry.is_personal)continue;
     let control=row.parentElement.querySelector('.roomNotificationButton');
     if(!control){control=button('',()=>toggleRoom(cid));control.className='roomNotificationButton';control.dataset.roomId=cid;row.after(control)}
     const active=on&&(prefs?.channels[String(cid)]||prefs?.mode)!=='off';
     setControlIcon(control,'bell',!on?uiText("전체 알림을 켜면 방별 알림을 변경할 수 있습니다."):active?uiText("{0} 알림 끄기",title(entry)):uiText("{0} 알림 켜기",title(entry)));
     control.setAttribute('aria-pressed',String(active));control.classList.toggle('notificationMuted',!active);control.disabled=!prefs||preferenceBusy||!on;
   }
 }
 function reset(){generation++;preferenceRevision++;preferenceBusy=false;owner=loginName;notificationCursor=null;prefs=null;lastRoom=null;roomLive=null;lastHeartbeat=0;noticeHolder.replaceChildren();for(const n of desktopNotices)n.close();desktopNotices.clear();liveSummary.textContent=typingSummary.textContent='';for(const d of [settings,peopleDialog,channelDialog,mediaDialog])d.close();tasks.reset();renderNotificationControls()}
 const tasks=window.messengerTasks=createMessageTasks(showNotice,enabled);
 window.messengerNotifications={enabled,render:renderNotificationControls,reset};
 async function tick(){
   if(working)return;if(!user){if(owner){reset();owner=''}return}if(owner!==loginName)reset();working=true;const gen=generation,account=loginName,cid=current;
   toolbar.hidden=!user;mediaButton.disabled=channelNotice.disabled=peopleButton.disabled=!cid;
   if(lastRoom!==cid){lastRoom=cid;roomLive=null;liveSummary.textContent=typingSummary.textContent='';lastHeartbeat=0;lastInput=0;if(peopleDialog.open)peopleDialog.close()}
   if(Date.now()-lastHeartbeat>10000)heartbeat();if(Date.now()-lastVersion>30000){lastVersion=Date.now();checkVersion()}
   try{
     const revision=preferenceRevision,feed=await api(base+'/notifications'+(notificationCursor===null?'':'?after='+notificationCursor));if(gen!==generation||account!==loginName)return;
     const initial=notificationCursor===null;
     notificationCursor=feed.cursor;if(revision===preferenceRevision&&!preferenceBusy)acceptPreferences(feed.preferences);
     tasks.poll(feed.tasks,initial);
     for(const n of feed.items){if(!allowed(n.conversation_id,Boolean(n.mentioned))||(current===n.conversation_id&&!document.hidden&&document.hasFocus()))continue;const key='sai:notice:'+base+':'+account;try{if(Number(localStorage.getItem(key))>=n.id)continue;localStorage.setItem(key,String(n.id))}catch{}
       showNotice(n.sender+' · '+n.room_name,n.body,'message-'+n.id,()=>selectRoom(n.conversation_id,n.id))}
     if(cid){const live=await api(base+'/conversations/'+cid+'/live');if(gen===generation&&account===loginName&&cid===current)renderLive(live)}
   }catch(e){if(e.status===404)checkVersion()}finally{working=false}
 }
 setInterval(tick,3000);tick();checkVersion();
})();

// Personal tasks use the same authenticated feed and notification preferences as chat.
function createMessageTasks(showNotice, enabled) {
  const endpoint = base + '/tasks';
  const label = uiText("내 할 일");
  const addLabel = uiText("내 할 일에 추가");
  const displayTime = ms => new Date(ms).toLocaleString(uiLocale, {dateStyle:'medium', timeStyle:'short'});
  const badge = make('span'), nav = setControlIcon(make('button'), 'check', label, true);
  nav.id = 'openTasks'; nav.hidden = true; badge.id = 'taskBadge'; badge.hidden = true;
  nav.append(badge); $('#openSaved').before(nav);
  function control(text, action, icon) {
    const b = make('button'); b.type = 'button'; b.onclick = action;
    if (icon) setControlIcon(b, icon, text);
    else b.textContent = text;
    return b;
  }
  function panel(id, title) {
    const d = make('dialog'), h = make('h2');
    h.textContent = title; d.id = id; d.append(h); document.body.append(d);
    return d;
  }
  const list = panel('taskList', label), tabs = make('div'), rows = make('div'), status = make('p');
  const edit = panel('taskEditor', addLabel), form = make('form'), name = make('input');
  const toggle = make('input'), schedule = make('div'), date = make('input'), hint = make('small');
  const error = make('p'), save = make('button'), shortcuts = make('div');
  let epoch = 0, version = 0, showingDone = false, items = [], editing = null;
  let loading = false, writing = false, claiming = false;
  const pendingTab = control(uiText("할 일"), () => setTab(false));
  const doneTab = control(uiText("완료"), () => setTab(true));
  tabs.className = 'controls'; tabs.append(pendingTab, doneTab);
  status.setAttribute('role','status'); list.append(tabs, rows, status);

  function fieldLabel(text, input) {
    const l = make('label'); l.append(text, input); return l;
  }
  function localTime(d) {
    const two = n => String(n).padStart(2,'0');
    return d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate())+'T'+two(d.getHours())+':'+two(d.getMinutes());
  }
  function preset(tomorrow) {
    const d = new Date();
    if (tomorrow) { d.setDate(d.getDate()+1); d.setHours(9,0,0,0); }
    else d.setTime(d.getTime()+3600000);
    date.value = localTime(d);
  }
  form.id = 'taskForm'; name.required = true; name.maxLength = 160; name.autofocus = true;
  toggle.type = 'checkbox'; date.type = 'datetime-local'; date.required = true;
  date.setAttribute('aria-label',uiText("알림 시간"));
  const remind = fieldLabel(uiText("알림 받기"), toggle);
  remind.prepend(toggle);
  toggle.onchange = () => {
    schedule.hidden = date.disabled = !toggle.checked;
    hint.textContent = !enabled() ? uiText("전체 알림이 꺼져 있거나 방해 금지 중입니다.") :
      uiText("메신저를 닫으면 다시 열 때 알려드려요.");
    error.textContent = '';
  };
  shortcuts.className = 'taskShortcuts';
  shortcuts.append(control(uiText("1시간 후"), () => preset(false)), control(uiText("내일 오전 9시"), () => preset(true)));
  const zone = make('small'); zone.textContent = Intl.DateTimeFormat().resolvedOptions().timeZone;
  shortcuts.append(zone); schedule.append(date, shortcuts, hint);
  error.setAttribute('role','alert');
  save.textContent = uiText("저장"); save.type = 'submit';
  form.append(fieldLabel(uiText("할 일"),name),remind,schedule,error,control(uiText("취소"),()=>edit.close()),save);
  edit.append(form);
  function editor(item) {
    editing = item; name.value = item.title; save.disabled = false;
    edit.querySelector('h2').textContent = item.revision ? uiText("할 일 수정") : addLabel;
    toggle.checked = item.remind_at !== null;
    if (toggle.checked) date.value = localTime(new Date(item.remind_at));
    else preset(true);
    toggle.onchange(); edit.showModal();
  }
  function jump(item) {
    list.close();
    selectRoom(item.conversation_id,item.message_id,item.reply_id);
  }
  function count(value) {
    badge.hidden = !value; badge.textContent = value ? String(value) : '';
    nav.setAttribute('aria-label', value ? label+' ('+value+')' : label);
  }
  function setTab(done) {
    showingDone = done;
    pendingTab.setAttribute('aria-pressed', String(!done));
    doneTab.setAttribute('aria-pressed', String(done));
    render();
  }
  function render() {
    rows.replaceChildren();
    const selected = items.filter(item => Boolean(item.completed) === showingDone);
    status.textContent = selected.length ? '' : uiText("할 일이 없습니다.");
    for (const item of selected) {
      const row = make('div'), check = make('input'), link = make('button'), metadata = make('small');
      const room = rooms.find(r => r.id === item.conversation_id);
      row.className = 'personalTask'; check.type = 'checkbox'; check.checked = showingDone;
      check.setAttribute('aria-label',(showingDone ? uiText("다시 열기") : uiText("완료"))+' · '+item.title);
      check.onchange = () => {
        check.checked = showingDone;
        write('/toggle',{revision:item.revision});
      };
      link.className = 'taskSource'; link.type = 'button'; link.title = uiText("원문 보기");
      link.textContent = item.title; link.onclick = () => jump(item);
      metadata.textContent = room ? title(room) : uiText("원문 보기");
      link.append(metadata);
      if (item.remind_at && !item.completed) {
        const time = make('time');
        time.dateTime = new Date(item.remind_at).toISOString();
        time.append(window.MessengerIcons.icon('bell'),displayTime(item.remind_at));
        time.classList.toggle('due', item.remind_at <= Date.now()); link.append(time);
      }
      row.append(check,link);
      if (!showingDone) row.append(control(uiText("할 일 수정"),()=>editor(item),'pencil'));
      row.append(control(uiText("삭제하기"),()=>{
        if (confirm(uiText("이 할 일을 삭제할까요?"))) write('/remove',{revision:item.revision});
      },'minus'));
      rows.append(row);
    }
  }
  function update(next) {
    items = next;
    count(items.filter(t=>!t.completed && t.remind_at && t.remind_at<=Date.now()).length);
    if (list.open) render();
  }
  async function write(path, body) {
    if (writing) return;
    loading = false; writing = true; save.disabled = true;
    const gen = epoch; version++;
    try {
      const page = await api(endpoint+path,'POST',body);
      if (gen !== epoch) return;
      if (!path) {
        edit.close();
        $('#status').textContent = uiText("할 일을 저장했습니다.")+(body.remind_at?' '+displayTime(body.remind_at):'');
      }
      update(page.items);
    } catch(e) {
      if (gen !== epoch) return;
      (edit.open ? error : list.open ? status : $('#status')).textContent = e.message;
    } finally {
      if (gen === epoch) { writing = false; save.disabled = false; }
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    const {message_id,reply_id,revision,remind_at} = editing;
    const at = toggle.checked ? new Date(date.value).getTime() : null;
    if (!name.value.trim()) { name.value = ''; name.reportValidity(); return; }
    if (toggle.checked && (!Number.isFinite(at) || localTime(new Date(at)) !== date.value ||
          (at<=Date.now() && at!==remind_at))) {
      error.textContent = uiText("현재보다 늦은 시간을 선택하세요."); date.focus(); return;
    }
    write('',{message_id,reply_id,revision,title:name.value.trim(),remind_at:at});
  };
  async function load(source) {
    const seq = ++version;
    loading = true;
    try {
      const page = await api(endpoint);
      if (seq !== version) return;
      if (source) {
        const old = page.items.find(t=>t.message_id===source.message_id && t.reply_id===source.reply_id);
        if (old?.completed) {
          list.showModal(); setTab(true); update(page.items); status.textContent = uiText("이미 내 할 일에 있습니다.");
        } else editor(old || source);
      } else if (list.open && (status.textContent || JSON.stringify(page.items)!==JSON.stringify(items))) update(page.items);
    } catch(e) {
      if (seq === version) (list.open ? status : $('#status')).textContent = e.message;
    } finally { if (seq === version) loading = false; }
  }
  nav.onclick = () => {
    items = []; setTab(false); status.textContent = uiText("불러오는 중…"); list.showModal(); load();
  };
  const add = setControlIcon(make('button'),'check',addLabel,true);
  add.id = 'taskFromMore'; $('#manageForm').before(add);
  async function poll(summary, initial) {
    if (initial) nav.hidden = !summary;
    if (list.open && Number(badge.textContent) !== (summary?.overdue || 0)) render();
    count(summary?.overdue || 0);
    if (list.open && !loading && !writing && !edit.open) load();
    if (!summary?.pending || claiming || !enabled()) return;
    const gen = epoch;
    claiming = true;
    try {
      const {task} = await api(endpoint+'/notify','POST',{});
      if (task && gen === epoch && enabled()) {
        showNotice(uiText("할 일 알림"),task.title,'task-'+task.id,()=>jump(task));
      }
    } catch { /* Retry outstanding alerts on the next feed refresh. */ }
    finally { if(gen === epoch) claiming = false; }
  }
  return {
    available: () => !nav.hidden, poll,
    manage(dialog,editOnly,task) {
      add.hidden = editOnly || nav.hidden;
      add.onclick = () => { dialog.close(); task(); };
    },
    fromMessage(message_id,reply_id,text) {
      load({message_id,reply_id,title:text.trim().replace(/\s+/g,' ').slice(0,160),revision:null,remind_at:null});
    },
    reset() {
      epoch++; version++; items = []; editing = null; loading = writing = claiming = false;
      nav.hidden = true; count(0); list.close(); edit.close(); rows.replaceChildren(); name.value = '';
    }
  };
}
