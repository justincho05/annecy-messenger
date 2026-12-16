/* This window keeps only its own conversation in memory, separate from company chats. */
(() => {
  if (isMailWindow || composeWindow) return;
  const launch = make('button'), card = make('div'), hint = make('p');
  launch.type = 'button'; launch.id = 'openAISearch'; setControlIcon(launch,'search',uiText("AI 검색"),true);
  card.className = 'aiMenuItem'; hint.className = 'aiToolHint'; hint.textContent = uiText("웹에서 찾고 AI에게 이어서 물어보세요.");
  card.append(launch,hint); $('#aiToolsMenu').append(card);
  const dialog = make('dialog'), title = make('h2'), close = make('button');
  dialog.id = 'aiSearchDialog'; title.textContent = uiText("AI 검색"); close.type = 'button'; close.textContent = uiText("닫기"); close.onclick = () => dialog.close();
  const tools = make('div'), clear = make('button'), help = make('details'), helpTitle = make('summary'), helpText = make('p');
  tools.className = 'aiSearchTools'; clear.type = 'button'; setControlIcon(clear,'plus',uiText("새 대화"),true);
  helpTitle.textContent = uiText("이용 안내");
  helpText.textContent = uiText("질문과 이 창의 최근 대화가 OpenAI로 전송됩니다. 회사 채팅은 자동으로 읽지 않습니다. 새로고침·로그아웃하면 이 대화는 지워집니다. 공개 링크만 읽을 수 있으며 AI 답변은 확인해 주세요.");
  help.append(helpTitle,helpText); tools.append(clear,help);
  const log = make('div'), empty = make('div'), emptyTitle = make('strong'), emptyText = make('p');
  log.id = 'aiSearchMessages'; log.setAttribute('role','log'); log.setAttribute('aria-live','polite'); log.setAttribute('aria-label',uiText("AI와의 대화"));
  empty.className = 'aiSearchEmpty'; emptyTitle.textContent = uiText("무엇이 궁금하세요?"); emptyText.textContent = uiText("질문이나 링크를 보내 보세요."); empty.append(window.MessengerIcons.icon('sparkle'),emptyTitle,emptyText); log.append(empty);
  const status = make('p'), form = make('form'), input = make('textarea'), send = make('button'), note = make('small');
  status.id = 'aiSearchStatus'; status.setAttribute('role','status'); form.id = 'aiSearchForm';
  input.id = 'aiSearchInput'; input.rows = 2; input.maxLength = 4000; input.required = true; input.placeholder = uiText("질문이나 링크를 입력하세요"); input.setAttribute('aria-label',input.placeholder);
  send.type = 'submit'; setControlIcon(send,'send',uiText("보내기")); note.textContent = uiText("Enter로 전송 · Shift + Enter로 줄바꿈");
  form.append(input,send); dialog.append(title,close,tools,log,status,form,note); document.body.append(dialog);
  let owner = '', generation = 0, busy = false, history = [];
  let position = null, drag = null, collapsed = false, unread = false, savedScroll = 0;
  const fold = make('button'), activity = make('span');
  fold.type = 'button'; fold.id = 'aiSearchFold'; activity.className = 'aiSearchActivity'; activity.setAttribute('role','status');
  function windowState() {
    setControlIcon(fold,collapsed?'plus':'minus',collapsed?uiText("펼치기"):uiText("접기"));
    fold.setAttribute('aria-expanded',String(!collapsed)); fold.setAttribute('aria-controls','aiSearchBody');
    activity.hidden = !collapsed || (!busy && !unread);
    activity.classList.toggle('busy',busy);
    activity.setAttribute('aria-label',busy?uiText("AI가 답변을 준비하고 있습니다…"):uiText("AI 답변이 도착했습니다."));
    activity.title = activity.getAttribute('aria-label');
  }
  function place(left, top) {
    const view = window.visualViewport, x = view?.offsetLeft || 0, y = view?.offsetTop || 0;
    const width = view?.width || innerWidth, height = view?.height || innerHeight;
    position = {left:Math.max(x+8,Math.min(left,x+width-dialog.offsetWidth-8)),top:Math.max(y+8,Math.min(top,y+height-dialog.offsetHeight-8))};
    Object.assign(dialog.style,{left:position.left+'px',top:position.top+'px',right:'auto',bottom:'auto'});
  }
  function fit() { if (dialog.open && position) place(position.left,position.top); }
  function setCollapsed(value, focus = true) {
    const body = dialog.querySelector('.surfaceBody'); if (!body) return;
    const rect = {left:dialog.offsetLeft,top:dialog.offsetTop};
    if (value && !collapsed) savedScroll = log.scrollTop;
    const showLatest = unread; collapsed = value;
    dialog.classList.toggle('aiSearchCollapsed',collapsed); body.inert = collapsed; body.hidden = collapsed;
    if (!collapsed) unread = false;
    windowState(); if (dialog.open) place(rect.left,rect.top);
    if (collapsed) { if (focus) fold.focus({preventScroll:true}); }
    else requestAnimationFrame(() => { log.scrollTop = showLatest ? log.scrollHeight : savedScroll; if (focus) input.focus({preventScroll:true}); });
  }
  function prepareWindow() {
    const header = dialog.querySelector('.surfaceHeader'), body = dialog.querySelector('.surfaceBody');
    if (!header || fold.isConnected) return;
    body.id = 'aiSearchBody'; header.insertBefore(activity,close); header.insertBefore(fold,close);
    header.title = uiText("제목줄을 끌어서 이동"); windowState();
  }
  function stopDrag() {
    const previous = drag; drag = null; dialog.classList.remove('isDragging');
    if (previous?.header.hasPointerCapture(previous.id)) previous.header.releasePointerCapture(previous.id);
  }
  dialog.addEventListener('pointerdown',e => {
    const header = e.target.closest('.surfaceHeader');
    if (!header || e.target.closest('button,a,input,textarea,select') || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault(); const rect = dialog.getBoundingClientRect();
    drag = {id:e.pointerId,x:e.clientX,y:e.clientY,left:rect.left,top:rect.top,header};
    header.setPointerCapture(e.pointerId); dialog.classList.add('isDragging');
  });
  dialog.addEventListener('pointermove',e => { if (drag?.id === e.pointerId) { e.preventDefault(); place(drag.left+e.clientX-drag.x,drag.top+e.clientY-drag.y); } });
  for (const event of ['pointerup','pointercancel','lostpointercapture']) dialog.addEventListener(event,e=>{if(drag?.id===e.pointerId)stopDrag()});
  dialog.addEventListener('close',stopDrag); window.addEventListener('blur',stopDrag);
  window.addEventListener('resize',fit); window.visualViewport?.addEventListener('resize',fit); window.visualViewport?.addEventListener('scroll',fit);
  fold.onclick = () => setCollapsed(!collapsed);
  const account = () => user ? base + ':' + loginName : '';
  function update() { send.disabled = busy || !input.value.trim() || !user; input.readOnly = busy; clear.disabled = busy; log.setAttribute('aria-busy',String(busy)); windowState(); }
  function clearChat() { history = []; unread = false; savedScroll = 0; log.replaceChildren(empty); status.textContent = ''; input.value = ''; update(); }
  function reset() { generation++; owner = ''; busy = false; clearChat(); stopDrag(); dialog.close(); setCollapsed(false,false); position = null; for (const key of ['left','top','right','bottom']) dialog.style.removeProperty(key); }
  function ensureAccount() { if (owner !== account()) { reset(); owner = account(); } return Boolean(owner); }
  function append(role, text, citations = []) {
    empty.remove(); const entry = make('div'), label = make('small'), content = make('p'); entry.className = 'aiSearchMessage ' + role;
    label.textContent = role === 'user' ? uiText("나") : uiText("AI 도우미"); content.dir = 'auto';
    const chars = Array.from(text); let position = 0;
    const renderText = role === 'assistant' ? window.MessengerLinks.formatted : window.MessengerLinks.append;
    for (const citation of citations) {
      if (citation.start < position || citation.end > chars.length || !window.MessengerLinks.safeUrl(citation.url)) continue;
      renderText(content,chars.slice(position,citation.start).join(''));
      const a = window.MessengerLinks.link(citation.url,'[' + citation.title + ']'); a.className = 'aiSearchCitation'; content.append(a); position = citation.end;
    }
    renderText(content,chars.slice(position).join('')); entry.append(label,content); log.append(entry);
    while (log.childElementCount > 40) log.firstElementChild.remove(); log.scrollTop = log.scrollHeight; savedScroll = log.scrollTop; return entry;
  }
  function context(question) {
    const messages = history.slice(-20); let size = messages.reduce((n,m)=>n+Array.from(m.content).length,Array.from(question).length);
    const bytes = () => new TextEncoder().encode(JSON.stringify({messages:[...messages,{role:'user',content:question}]})).length;
    while (messages.length && (size > 32000 || bytes() > 60000)) { size -= Array.from(messages.shift().content).length; size -= Array.from(messages.shift().content).length; }
    return [...messages,{role:'user',content:question}];
  }
  launch.onclick = () => { if (!ensureAccount()) return; prepareWindow(); if (!dialog.open) dialog.show(); if (collapsed) setCollapsed(false); fit(); input.focus({preventScroll:true}); };
  dialog.addEventListener('toggle',e=>{if(e.newState==='open')requestAnimationFrame(()=>{fit();if(!collapsed)input.focus({preventScroll:true})})});
  dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();dialog.close()}});
  clear.onclick = () => { if (busy) return; clearChat(); input.focus(); };
  input.oninput = update;
  input.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); dialog.close(); } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!busy && input.value.trim()) form.requestSubmit(); } };
  form.onsubmit = async e => {
    e.preventDefault(); if (!ensureAccount() || busy || !input.value.trim()) return;
    const question = input.value.trim(), gen = generation, identity = owner, messages = context(question);
    const pending = append('user',question); busy = true; status.textContent = uiText("AI가 답변을 준비하고 있습니다…"); update();
    try {
      const result = await api(base+'/ai/search','POST',{messages}); if (gen !== generation || identity !== account()) return;
      append('assistant',result.text,result.citations); unread = collapsed; history = [...messages,{role:'assistant',content:result.text}]; input.value = '';
      status.textContent = result.searched ? uiText("웹 검색을 참고한 답변입니다. 출처를 확인하세요.") : '';
    } catch (err) { if (gen === generation && identity === account()) { pending.remove(); if (!history.length) log.replaceChildren(empty); status.textContent = err.message; if (err.status === 401) reset(); } }
    finally { if (gen === generation && identity === account()) { busy = false; update(); if (dialog.open && !collapsed && dialog.contains(document.activeElement)) input.focus({preventScroll:true}); } }
  };
  window.messengerAISearch = {reset}; update();
})();
