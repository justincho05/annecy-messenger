/* Local SVG controls: no external font, image, or icon service is required. */
(() => {
  const paths = {
    language: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M2 12h20M12 2c5 5 5 15 0 20-5-5-5-15 0-20'],
    sparkle: ['M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z'],
    search: ['M16 16l5 5', 'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0'],
    bookmark: ['M6 3h12v18l-6-4-6 4z'],
    pin: ['M8 3h8M9 3v6l-3 4v2h12v-2l-3-4V3M12 15v6'],
    reply: ['M9 5l-6 6 6 6M3 11h10c5 0 8 3 8 8'],
    more: ['M5 12h.01M12 12h.01M19 12h.01'],
    reaction: ['M20 10a8 8 0 1 0-10 10M8 9h.01M14 9h.01M8 14c1.5 2 4.5 2 6 0M19 15v6M16 18h6'],
    mail: ['M3 5h18v14H3zM3 6l9 7 9-7'],
    note: ['M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h5'],
    bell: ['M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 21h4M12 2v2'],
    settings: ['M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6'],
    image: ['M3 3h18v18H3zM3 16l5-5 5 5 3-3 5 5M15 7h.01'],
    users: ['M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M5 21v-3a7 7 0 0 1 14 0v3M3 8a3 3 0 0 1 3-3M21 8a3 3 0 0 0-3-3M2 20v-3a5 5 0 0 1 2-4M22 20v-3a5 5 0 0 0-2-4'],
    clip: ['M8 13l7-7a3 3 0 0 1 4 4L9 20a5 5 0 0 1-7-7L13 2M6 15l9-9'],
    send: ['M3 3l18 9-18 9 4-9zM7 12h14'],
    pencil: ['M4 16L16 4l4 4L8 20H4zM13 7l4 4'],
    close: ['M5 5l14 14M19 5L5 19'],
    plus: ['M12 4v16M4 12h16'],
    menu: ['M4 6h16M4 12h16M4 18h16'],
    logout: ['M10 3H4v18h6M9 12h12M17 8l4 4-4 4'],
  };
  const css = document.createElement('style');
  css.textContent = `
    .saiControl{display:inline-flex;align-items:center;justify-content:center;gap:7px;vertical-align:middle;min-height:36px;line-height:1.3;border-radius:8px}
    .saiControl[hidden]{display:none}
    .saiIcon{display:block;flex:none;width:20px;height:20px;pointer-events:none}
    .saiControl.saiIconOnly{width:36px;height:36px;min-width:36px;padding:8px;margin:0;flex:none}
    .saiIconOnly>.saiLabel{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
    .saiControl:focus-visible{outline:2px solid #2479c7;outline-offset:3px}
    .saiControl:disabled{cursor:default;opacity:.5}
    .workspaceNav .saiControl{justify-content:flex-start;gap:10px;min-height:40px;padding:8px 13px;text-align:left;color:inherit}
    .featureNav.saiControl{display:flex}
    .menu.saiControl{display:none}
    @media(max-width:680px){main>section{min-width:0}.menu.saiControl{display:inline-flex}.top{flex-wrap:wrap;gap:8px;padding:12px 16px}.top #title{flex:1 1 100px}}
    #messages .reactionStrip,#messages .messageActions{display:inline-flex;vertical-align:middle;align-items:center;flex-wrap:wrap;gap:2px;margin:3px 2px 0 0}
    #messages .manageButton.saiControl{display:inline-flex;vertical-align:middle;margin:3px 0 0}
    #messages .manageButton.saiControl[hidden]{display:none}
    #messages .saiControl.saiIconOnly{width:36px;height:36px;padding:8px;color:#52677e;background:transparent}
    #messages .saiControl:hover{color:#174d88;background:#eaf2fc}
    #messages .reactionStrip [data-emoji]{min-width:32px;min-height:32px;margin:0;padding:4px 6px}
    .top .saiControl,.featureTools .saiControl{min-height:36px}
    footer form button.saiControl{white-space:nowrap;flex-shrink:0;min-width:88px}
    .top #title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .featureTools button.saiIconOnly{width:36px;height:36px;padding:8px}
    #renameChannel.saiControl{width:36px;height:36px;padding:8px}
    #logout.saiControl{flex:none;color:#dce7f4}
    .pickFiles.saiControl{position:relative;cursor:pointer}
    .pickFiles.saiControl input{margin:0}
    #saiTooltip{position:fixed;z-index:4000;max-width:min(260px,calc(100vw - 16px));padding:7px 10px;border-radius:7px;background:#172c46;color:white;font-size:12px;line-height:1.45;box-shadow:0 3px 12px #0003;pointer-events:auto;overflow-wrap:anywhere}
    #saiTooltip[hidden]{display:none}
    @media(pointer:coarse){.saiControl.saiIconOnly,#messages .saiControl.saiIconOnly,.featureTools button.saiIconOnly,#renameChannel.saiControl{width:44px;height:44px;min-width:44px}.saiControl{min-height:44px}}
  `;
  document.head.append(css);

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [key, value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':name==='more'?'3':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false',class:'saiIcon'})) svg.setAttribute(key,value);
    for (const d of paths[name] || paths.more) {
      const path = document.createElementNS(svg.namespaceURI,'path');
      path.setAttribute('d',d);svg.append(path);
    }
    return svg;
  }

  function set(control, name, label, visibleText=false, retained=[]) {
    const text = document.createElement('span');
    text.className='saiLabel';text.textContent=typeof visibleText==='string'?visibleText:label;
    control.replaceChildren(icon(name),text,...retained.filter(Boolean));
    control.classList.add('saiControl');
    control.classList.toggle('saiIconOnly',!visibleText);
    control.setAttribute('aria-label',label);
    control.removeAttribute('title');
    if (!visibleText) control.dataset.saiTooltip=label;
    else delete control.dataset.saiTooltip;
    return control;
  }
  window.MessengerIcons={set,icon};

  // Tooltips work with pointer hover and keyboard focus; Escape dismisses them.
  const tip=document.createElement('div');tip.id='saiTooltip';tip.role='tooltip';tip.hidden=true;document.body.append(tip);
  let active=null,previousDescription=null,timer=null;
  function hide() {
    clearTimeout(timer);tip.hidden=true;
    if(active){if(previousDescription===null)active.removeAttribute('aria-describedby');else active.setAttribute('aria-describedby',previousDescription)}
    active=null;previousDescription=null;
  }
  function show(control) {
    if(!control?.dataset.saiTooltip||!control.isConnected)return;
    hide();active=control;previousDescription=control.getAttribute('aria-describedby');
    (control.closest('dialog[open]')||document.body).append(tip);
    tip.textContent=control.dataset.saiTooltip;tip.hidden=false;
    control.setAttribute('aria-describedby',[previousDescription,tip.id].filter(Boolean).join(' '));
    const box=control.getBoundingClientRect(),bounds=tip.getBoundingClientRect();
    tip.style.left=Math.max(8,Math.min(box.left+(box.width-bounds.width)/2,innerWidth-bounds.width-8))+'px';
    tip.style.top=(box.top>=bounds.height+12?box.top-bounds.height-8:Math.min(box.bottom+8,innerHeight-bounds.height-8))+'px';
  }
  const leave=()=>{clearTimeout(timer);timer=setTimeout(hide,140)};
  document.addEventListener('pointerover',e=>{const control=e.target.closest?.('[data-sai-tooltip]');if(control&&control!==active)show(control)});
  document.addEventListener('pointerout',e=>{if(active?.contains(e.target)&&!active.contains(e.relatedTarget)&&!tip.contains(e.relatedTarget))leave()});
  tip.addEventListener('pointerenter',()=>clearTimeout(timer));tip.addEventListener('pointerleave',leave);
  document.addEventListener('focusin',e=>{const control=e.target.closest?.('[data-sai-tooltip]');if(control)show(control)});
  document.addEventListener('focusout',hide);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()});
  document.addEventListener('pointerdown',hide,true);
  document.addEventListener('scroll',()=>{const control=active;if(control?.contains(document.activeElement))show(control);else hide()},true);window.addEventListener('resize',hide);

  const decorate=(selector,name,label,visible=false,retained=[])=>{
    const control=document.querySelector(selector);if(control)set(control,name,label,visible,retained);
  };
  decorate('#openNotes','mail',uiText("쪽지함"),true,[document.getElementById('noteBadge')]);
  decorate('#openSearch','search',uiText("대화 검색"),true);
  decorate('#openSaved','bookmark',uiText("저장한 메시지"),true);
  decorate('#enableMentionAlerts','bell',uiText("시스템 알림 켜기"),true);
  decorate('#openPins','pin',uiText("고정 목록"));
  decorate('#renameChannel','pencil',uiText("나에게 보이는 채널 이름 변경"));
  decorate('#logout','logout',uiText("로그아웃"));
  decorate('#create','plus',uiText("채널 만들기"));
  decorate('#newdm','plus',uiText("새 다이렉트 메시지"));
  decorate('.menu','menu',uiText("대화 목록 열기"));
  // Preserve native file inputs and the unread-note badge when decorating their labels.
  for(const [id,label] of [['chatFiles',uiText("사진·파일 첨부")],['noteFiles',uiText("쪽지 파일 첨부")]]){
    const input=document.getElementById(id);if(input){input.setAttribute('aria-label',label);set(input.closest('label'),'clip',label,false,[input])}
  }
  decorate('footer form button','send',uiText("메시지 보내기"),uiText("보내기"));
  for(const id of ['closeSearch','closeVisibility','mediaClose','closeLibrary','closeThread','closeDirectory','closeManage','closeNotes','cancelNoteReply','incomingClose']){
    decorate('#'+id,'close',uiText("닫기"));
  }
})();
