/* Lucide 1.90.0, bundled SVG sprite; license and provenance are in assets/icons and assets/sources.json. */
(() => {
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

  const iconNames = new Set(['language','sparkle','search','bookmark','pin','reply','copy','minus','more','reaction','mail','note','bell','settings','image','users','clip','send','pencil','close','plus','menu','logout','chat','profile','check','chevron','globe','lock','download','file']);
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [key, value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false',class:'saiIcon'})) svg.setAttribute(key,value);
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', '/assets/icons/lucide.svg#' + (iconNames.has(name) ? name : 'more'));
    svg.append(use);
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
  decorate('#openSearch','search',uiText("메시지 검색"),true);
  decorate('#openSaved','bookmark',uiText("저장한 메시지"),true);
  decorate('#enableMentionAlerts','bell',uiText("시스템 알림 켜기"),true);
  decorate('#openPins','pin',uiText("고정 메시지"));
  decorate('#renameChannel','pencil',uiText("채널 이름 변경"));
  decorate('#logout','logout',uiText("로그아웃"));
  decorate('#create','plus',uiText("채널 만들기"));
  decorate('#newdm','plus',uiText("새 개인 메시지"));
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
