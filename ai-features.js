/* Personal AI views. Original message DOM stays intact for editing, quoting and search. */
(() => {
  if (isMailWindow || composeWindow) return;
  const style = make('style');
  style.textContent = `
    .aiSourceHidden{display:none!important}.aiTranslation{min-width:0;max-width:100%;overflow-wrap:anywhere}
    .aiTranslatedText{white-space:pre-wrap;padding:10px 14px;background:#eef4fb;border-radius:10px;line-height:1.55}
    .aiTranslationMeta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;color:#52677e;margin:3px 0}
    #messages .aiOriginalToggle{font-size:12px;color:#175bae;padding:5px;min-height:32px;text-decoration:underline}
    .aiOriginal{white-space:pre-wrap;border-left:2px solid #b7cde7;padding:6px 10px;line-height:1.5}
    .aiOriginal[hidden]{display:none}.aiServiceState{font-size:12px;color:#52677e}.aiServiceState:empty{display:none}
    .aiDialog label{display:block;margin:12px 0}.aiDialog label input{margin-right:8px}
    .aiDialog .aiLanguages{border:0;padding:0;margin:12px 0;min-width:0}
    .aiLanguages legend{font-weight:700;margin-bottom:8px}
    .aiDialog .aiLanguageOptions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;max-height:min(260px,32dvh);overflow:auto;padding:3px}
    .aiDialog .aiLanguageChoice{display:flex;align-items:center;gap:8px;margin:0;padding:10px;border:1px solid #c4d4e7;border-radius:8px;background:white;cursor:pointer;font-size:14px;min-height:48px}
    .aiLanguageChoice:has(input:checked){border-color:#175bae;background:#eaf2fc;color:#174d88;font-weight:700}
    .aiLanguageChoice:focus-within{outline:2px solid #175bae;outline-offset:1px}
    .aiDialog .aiLanguageChoice input{width:18px;height:18px;padding:0;margin:0;flex:none;accent-color:#175bae}
    .aiLanguageChoice span{min-width:0;overflow-wrap:anywhere}
    .aiLanguages:disabled{opacity:.6}.aiLanguages:disabled .aiLanguageChoice{cursor:default}
    .aiDialog .aiHint{font-size:13px;color:#52677e;line-height:1.6}.aiSummaryContent{line-height:1.65}
    .aiSummaryContent h3{margin:20px 0 8px}.aiSummaryContent li{margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere}
    .aiSummaryContent .aiCitation{display:inline-block;font-size:12px;color:#175bae;text-decoration:underline;padding:4px 6px}
    .aiSummaryContent:empty{display:none}.aiDialog [role=status]{white-space:pre-wrap}
  `;
  document.head.append(style);
  function button(text, run) { const b = make('button'); b.type = 'button'; b.textContent = text; b.onclick = run; return b; }
  function paragraph(text, cls = '') { const p = make('p'); p.textContent = text; p.className = cls; return p; }
  function dialog(title, id) {
    const d = make('dialog'), h = make('h2'); d.id = id; d.className = 'featureDialog aiDialog';
    h.textContent = title; h.id = id + '-title'; d.setAttribute('aria-labelledby', h.id); d.append(h); document.body.append(d); return d;
  }
  let owner = '', prefs = null, generation = 0, visit = 0, snapshot = null, prefRequest = null;
  let translating = false, cooldown = 0, timer = null, summaryBusy = false, summaryCount = 0;
  const cache = new Map(), rendered = new Map();
  const words = () => [uiText("주요 내용"), uiText("결정된 내용"), uiText("해야 할 일"), uiText("확인이 필요한 내용"), uiText("원문 보기"), uiText("원문 닫기"), uiText("요약할 안 읽은 메시지가 없습니다.")];
  const settings = dialog(uiText("언어 및 번역"), 'ai-settings'), form = make('form'), language = make('fieldset'), auto = make('input');
  language.className = 'aiLanguages'; auto.id = 'ai-auto'; auto.type = 'checkbox';
  const languageLabel = make('legend'); languageLabel.textContent = uiText("내 언어");
  const languageOptions = make('div'); languageOptions.className = 'aiLanguageOptions';
  language.append(languageLabel, languageOptions);
  const autoLabel = make('label'); autoLabel.append(auto, uiText("자동 번역"));
  const settingsStatus = paragraph(''); settingsStatus.setAttribute('role', 'status');
  const controls = make('div'); controls.className = 'controls';
  const save = make('button'); save.type = 'submit'; save.textContent = uiText("저장");
  controls.append(save, button(uiText("닫기"), () => settings.close()));
  form.append(language, paragraph(uiText("원하는 언어를 눌러 선택한 뒤 저장하세요. 메뉴와 안내도 선택한 언어로 바뀝니다. 아래로 내리면 더 많은 언어가 있어요."), 'aiHint'), autoLabel,
    paragraph(uiText("나에게 보이는 언어만 바뀝니다. 원래 메시지는 바뀌지 않아요."), 'aiHint'),
    paragraph(uiText("자동 번역을 켜거나 요약을 누르면 해당 메시지의 텍스트가 OpenAI로 전송됩니다. 첨부파일 내용은 보내지 않습니다."), 'aiHint'),
    settingsStatus, controls); settings.append(form);
  const nav = button(uiText("언어 및 번역"), openSettings); nav.className = 'featureNav'; setControlIcon(nav, 'language', uiText("언어 및 번역"), true);
  nav.id = 'openLanguageSettings';
  $('.workspaceNav').insertBefore(nav, $('#openSearch'));
  const summaryButton = button(uiText("대화 요약"), openSummary); setControlIcon(summaryButton, 'sparkle', uiText("대화 요약"), true);
  summaryButton.id = 'summarizeUnread';
  const serviceState = make('span'); serviceState.className = 'aiServiceState'; serviceState.setAttribute('role', 'status');
  const retry = button(uiText("번역 다시 시도"), () => { cooldown = 0; serviceState.textContent = ''; retry.hidden = true; schedule(); }); retry.hidden = true;
  retry.id = 'retryAITranslation';
  $('.featureTools').append(summaryButton, serviceState, retry);
  const summaryDialog = dialog(uiText("대화 요약"), 'ai-summary');
  const rangeLabel = make('label'), range = make('select'), dateFields = make('div');
  range.id = 'ai-summary-range'; rangeLabel.textContent = uiText("요약 범위"); rangeLabel.append(range);
  for (const [value, text] of [['unread', uiText("안 읽은 메시지")], ['today', uiText("오늘")], ['week', uiText("최근 7일")], ['custom', uiText("기간 선택")]]) {
    const option = make('option'); option.value = value; option.textContent = text; range.append(option);
  }
  dateFields.className = 'aiSummaryDates'; dateFields.hidden = true;
  const startDate = make('input'), endDate = make('input');
  for (const [input, text] of [[startDate, uiText("시작일")], [endDate, uiText("종료일")]]) {
    input.type = 'date'; const label = make('label'); label.textContent = text; label.append(input); dateFields.append(label);
  }
  const rangeHint = paragraph('', 'aiHint'), resultRange = paragraph('', 'aiSummaryRange');
  const summaryHelp = make('details'), summaryHelpTitle = make('summary');
  summaryHelp.className = 'aiSummaryHelp'; summaryHelpTitle.textContent = uiText("요약 안내");
  summaryHelp.append(summaryHelpTitle, paragraph(uiText("기간 요약에는 내가 보낸 메시지와 답글도 포함됩니다. 안 읽은 메시지 요약에는 답글이 포함되지 않습니다. 첨부파일 내용은 제외됩니다. 선택한 메시지와 작성자 이름·시각이 OpenAI로 전송됩니다. 결과는 나에게만 보이며 원문을 확인해 주세요."), 'aiHint'));
  const summaryStatus = paragraph(''); summaryStatus.setAttribute('role', 'status');
  const summaryContent = make('div'); summaryContent.className = 'aiSummaryContent';
  const summaryControls = make('div'); summaryControls.className = 'controls';
  const summarizeButton = button(uiText("요약하기"), () => runSummary(null, false));
  const nextButton = button(uiText("다음 메시지 요약"), () => {}); nextButton.hidden = true;
  summaryControls.append(summarizeButton, nextButton, button(uiText("닫기"), () => summaryDialog.close()));
  summaryDialog.append(rangeLabel, dateFields, rangeHint, summaryHelp, resultRange, summaryStatus, summaryContent, summaryControls);
  const recordPane = make('div');
  summaryContent.after(recordPane);
  let recordVersion = 0, sourceIds = [];
  function clearRecord() {
    recordVersion++; sourceIds = []; recordPane.replaceChildren();
  }
  async function showHistory() {
    const version = ++recordVersion, room = current;
    recordPane.replaceChildren();
    try {
      const data = await api(base+'/conversations/'+room+'/ai/history');
      if (version !== recordVersion || current !== room) return;
      recordPane.append(paragraph(data.items.length ? '요약 기록' : '아직 저장된 요약이 없습니다.'));
      for (const item of data.items) {
        const details = make('details'), title = make('summary'), body = paragraph(item.body);
        title.textContent = item.title; body.style.whiteSpace = 'pre-wrap';
        details.append(title,body); recordPane.append(details);
      }
    } catch (e) { if (version === recordVersion) recordPane.textContent = e.message; }
  }
  const historyButton = button('요약 기록', showHistory);
  summaryDialog.insertBefore(historyButton,rangeLabel);
  function editSummary() {
    const version = ++recordVersion, room = current, key = crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    const title = make('input'), body = make('textarea'), status = paragraph('');
    title.value = '대화 요약'; title.maxLength = 120; body.maxLength = 10000; body.rows = 12;
    body.value = [...summaryContent.querySelectorAll('section')].map(section =>
      [section.querySelector('h3').textContent,...[...section.querySelectorAll('li')].map(li=>li.firstChild.textContent)].join('\n')
    ).join('\n\n');
    const label = (name,input) => { const el=make('label'); el.append(name,input); input.style.width='100%'; return el; };
    const submit = button('이 대화방에 저장', async () => {
      if (!title.value.trim() || !body.value.trim() || body.value.length>10000) {status.textContent='제목과 내용을 확인하세요. 본문은 10,000자까지 저장할 수 있습니다.';return;}
      submit.disabled=true;
      try {
        await api(base+'/conversations/'+room+'/ai/history','POST',{title:title.value,body:body.value,sources:sourceIds,key});
        if (version === recordVersion) recordPane.replaceChildren(paragraph('이 대화방의 요약 기록에 저장했습니다.'));
      } catch (e) { status.textContent=e.message; submit.disabled=false; }
    });
    recordPane.replaceChildren(label('요약 제목',title),label('요약 본문',body),paragraph('저장하면 이 방의 참여자가 볼 수 있습니다.'),submit,status);
    title.focus();
  }
  range.onchange = () => { setRangeDates(); clearSummary(); };
  startDate.onchange = endDate.onchange = clearSummary;

  function restore() {
    for (const [p, item] of rendered) { p.classList.remove('aiSourceHidden'); item.node.remove(); }
    rendered.clear();
  }
  function reset() {
    clearRecord();
    generation++; visit++; owner = ''; prefs = null; prefRequest = null; snapshot = null; cache.clear(); restore();
    cooldown = 0; serviceState.textContent = ''; retry.hidden = true; settings.close(); summaryDialog.close();
    summaryContent.replaceChildren(); summaryStatus.textContent = ''; summaryBusy = false; updateSummary();
  }
  function ensureAccount() {
    const account = user ? base + ':' + loginName : '';
    if (account !== owner) { reset(); owner = account; }
    return Boolean(owner);
  }
  async function loadPrefs(force = false) {
    if (!ensureAccount()) return null;
    if (!force && prefs) return prefs;
    if (prefRequest) return prefRequest;
    const gen = generation;
    const request = api(base + '/ai/preferences').then(value => {
      if (gen !== generation) return null;
      prefs = value; serviceState.textContent = value.auto_translate && !value.available ? uiText(value.reason) : '';
      document.dispatchEvent(new CustomEvent('messenger:language-preferences', {detail:{auto_translate:value.auto_translate}}));
      updateSummary(); schedule(); return value;
    }).finally(() => { if (prefRequest === request) prefRequest = null; });
    prefRequest = request; return request;
  }
  async function openSettings() {
    settings.showModal(); settingsStatus.textContent = uiText("불러오는 중…"); save.disabled = true; language.disabled = true; auto.disabled = true;
    let ready = false;
    try {
      const value = await loadPrefs(true); if (!value) return;
      languageOptions.replaceChildren(...Object.entries(value.languages).map(([code, name]) => {
        const choice = make('label'), radio = make('input'), text = make('span');
        choice.className = 'aiLanguageChoice'; radio.type = 'radio'; radio.name = 'ai-language'; radio.value = code;
        radio.checked = code === value.language; text.textContent = name.split(' · ')[0]; radio.setAttribute('aria-label', text.textContent); choice.append(radio, text); return choice;
      }));
      auto.checked = value.auto_translate; ready = true;
      settingsStatus.textContent = value.available ? '' : uiText(value.reason);
    } catch (e) { settingsStatus.textContent = e.message; }
    finally { save.disabled = !ready; language.disabled = !ready; auto.disabled = !ready; }
  }
  form.onsubmit = async event => {
    event.preventDefault(); const selected = language.querySelector('input:checked'); if (!selected || save.disabled) return;
    if (selected.value !== uiLanguage && fileBatch) { settingsStatus.textContent = uiText("언어를 바꾸기 전에 진행 중인 파일 전송을 완료해 주세요."); return; }
    if (selected.value !== uiLanguage && current !== null && field.value) {
      try {
        localStorage.setItem(draftPrefix() + current, field.value);
        if (localStorage.getItem(draftPrefix() + current) !== field.value) throw Error();
      } catch { settingsStatus.textContent = uiText("작성 중인 메시지를 저장할 수 없습니다. 메시지를 보낸 뒤 언어를 바꿔 주세요."); return; }
    }
    save.disabled = true; language.disabled = true; auto.disabled = true; const gen = generation;
    try {
      const value = await api(base + '/ai/preferences', 'POST', { language: selected.value, auto_translate: auto.checked });
      if (gen !== generation) return;
      if (value.language !== uiLanguage) {
        if (current !== null) saveDraft(current, field.value);
        try { sessionStorage.setItem('sai:language-room:' + loginName, String(current)); } catch {}
        location.reload(); return;
      }
      generation++; prefs = value; cache.clear(); restore(); cooldown = 0; retry.hidden = true;
      document.dispatchEvent(new CustomEvent('messenger:language-preferences', {detail:{auto_translate:value.auto_translate}}));
      serviceState.textContent = value.auto_translate && !value.available ? uiText(value.reason) : '';
      summaryDialog.close(); summaryBusy = false; settings.close(); updateSummary(); schedule();
    } catch (e) { if (gen === generation) settingsStatus.textContent = e.message; }
    finally { save.disabled = false; language.disabled = false; auto.disabled = false; }
  };
  function leaveRoom() {
    clearRecord();
    visit++; snapshot = null; restore(); summaryDialog.close(); summaryContent.replaceChildren();
    summaryStatus.textContent = ''; summaryBusy = false; cooldown = 0; retry.hidden = true; updateSummary();
  }
  function updateSummary() {
    summaryButton.disabled = !user || current === null;
    summaryButton.setAttribute('aria-label', uiText("대화 요약"));
  }
  function page(data, cid) {
    if (!ensureAccount() || cid !== current) return;
    if (!snapshot && data.unread_snapshot) snapshot = data.unread_snapshot;
    updateSummary(); loadPrefs().then(schedule).catch(() => {}); schedule();
  }
  function candidates() {
    const items = [];
    for (const node of $('#messages').querySelectorAll('article[id^="message-"], .inlineReply[id^="inline-reply-"]')) {
      const p = node.querySelector('p'); if (!p) continue;
      const kind = node.classList.contains('inlineReply') ? 'reply' : 'message';
      if (kind === 'reply' && node.closest('article')?.querySelector('p')?.dataset.removed === 'true') continue;
      const id = Number(node.id.slice(kind === 'reply' ? 13 : 8)), body = p.textContent;
      if (p.hidden || p.dataset.removed === 'true' || !body.trim()) continue;
      items.push({ kind, id, body, p, node, key: [prefs?.language, kind, id, body].join('\u0000') });
    }
    return items;
  }
  function showTranslation(item, text) {
    const old = rendered.get(item.p); if (old?.key === item.key) return;
    if (old) { old.node.remove(); rendered.delete(item.p); item.p.classList.remove('aiSourceHidden'); }
    if (text === item.body) return;
    const wrap = make('div'), translated = make('div'), meta = make('div'), original = make('div');
    wrap.className = 'aiTranslation'; translated.className = 'aiTranslatedText'; translated.dir = 'auto'; translated.lang = prefs.language;
    window.MessengerLinks.set(translated,text); meta.className = 'aiTranslationMeta';
    const label = make('span'); label.textContent = 'AI · ' + (prefs.languages[prefs.language] || prefs.language).split(' · ')[0];
    original.id = 'ai-original-' + item.kind + '-' + item.id; original.className = 'aiOriginal'; original.dir = 'auto'; window.MessengerLinks.set(original,item.body); original.hidden = true;
    const toggle = button(words(prefs.language)[4], () => {
      original.hidden = !original.hidden; toggle.textContent = words(prefs.language)[original.hidden ? 4 : 5]; toggle.setAttribute('aria-expanded', String(!original.hidden));
    }); toggle.className = 'aiOriginalToggle'; toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-controls', original.id);
    meta.append(label, toggle); wrap.append(translated, meta, original); item.p.after(wrap); item.p.classList.add('aiSourceHidden');
    rendered.set(item.p, { key: item.key, node: wrap });
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(translateVisible, 120); }
  async function translateVisible() {
    if (!ensureAccount() || !prefs?.auto_translate) { restore(); return; }
    const all = candidates(), keys = new Map(all.map(item => [item.p, item.key]));
    for (const [p, item] of rendered) if (!p.isConnected || keys.get(p) !== item.key) {
      p.classList.remove('aiSourceHidden'); item.node.remove(); rendered.delete(p);
    }
    for (const item of all) if (cache.has(item.key)) showTranslation(item, cache.get(item.key));
    if (!prefs.available || translating || Date.now() < cooldown || current === null || document.hidden) return;
    const rect = $('#feed').getBoundingClientRect(), batch = []; let size = 0;
    for (const item of all) {
      const box = item.node.getBoundingClientRect();
      if (cache.has(item.key) || box.bottom < rect.top - 250 || box.top > rect.bottom + 250) continue;
      if (batch.length >= 12 || size + item.body.length > 8000) break;
      batch.push(item); size += item.body.length;
    }
    if (!batch.length) return;
    const gen = generation, roomVisit = visit, cid = current; translating = true;
    try {
      const result = await api(base + '/conversations/' + cid + '/ai/translations', 'POST', { items: batch.map(({kind, id}) => ({kind, id})) });
      if (gen !== generation || roomVisit !== visit || cid !== current || !prefs?.auto_translate || result.language !== prefs.language) return;
      for (const entry of result.items) {
        const item = batch.find(i => i.id === entry.id && i.kind === entry.kind && i.body === entry.body);
        if (item && item.p.isConnected && item.p.textContent === item.body && item.p.dataset.removed !== 'true') {
          cache.set(item.key, entry.text); showTranslation(item, entry.text);
        }
      }
      while (cache.size > 1000) cache.delete(cache.keys().next().value);
      serviceState.textContent = ''; retry.hidden = true;
    } catch (e) {
      if (gen === generation && roomVisit === visit) { cooldown = Date.now() + 65000; serviceState.textContent = e.message; retry.hidden = false; }
    } finally { translating = false; schedule(); }
  }
  function localDate(date) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }
  function setRangeDates() {
    dateFields.hidden = range.value !== 'custom';
    if (range.value === 'today' || range.value === 'week' || !startDate.value) {
      const end = new Date(), start = new Date(end); if (range.value !== 'today') start.setDate(start.getDate() - 6);
      startDate.value = localDate(start); endDate.value = localDate(end);
    }
  }
  function periodRequest() {
    if (!startDate.value || !endDate.value || startDate.value > endDate.value) throw new Error(uiText("시작일과 종료일을 확인해 주세요."));
    const midnight = value => { const [y, m, d] = value.split('-').map(Number); const date = new Date(0); date.setFullYear(y, m - 1, d); date.setHours(0, 0, 0, 0); return date; };
    const start = midnight(startDate.value), end = midnight(endDate.value); end.setDate(end.getDate() + 1);
    return {start: start.toISOString(), end: end.toISOString(), snapshot: null};
  }
  function summaryReady() {
    let valid = Boolean(snapshot?.count);
    if (range.value !== 'unread') { try { periodRequest(); valid = true; } catch { valid = false; } }
    summarizeButton.disabled = summaryBusy || !(prefs?.available || prefs?.summary_demo) || !valid;
    for (const input of [range, startDate, endDate]) input.disabled = summaryBusy;
  }
  function clearSummary() {
    clearRecord();
    summaryCount = 0; summaryContent.replaceChildren(); resultRange.textContent = ''; nextButton.hidden = true;
    rangeHint.textContent = range.value === 'unread' ? uiText("이 대화방에 들어올 때 안 읽었던 메시지를 요약합니다.") : uiText("{0} ~ {1} · 내 기기의 시간대 기준 · 답글 포함", startDate.value, endDate.value);
    summaryHelp.hidden = Boolean(prefs?.summary_demo);
    summaryStatus.textContent = prefs?.summary_demo ? '로컬 테스트 요약 · API 키 없이 대화에서 항목을 추출합니다.' : prefs && !prefs.available ? uiText(prefs.reason) : range.value === 'unread' ? (snapshot?.count ? uiText("안 읽었던 메시지 {0}개 · 내 언어로 요약합니다.", snapshot.count) : words()[6]) : '';
    if (range.value !== 'unread') { try { periodRequest(); } catch (e) { summaryStatus.textContent = e.message; } }
    summaryReady();
  }
  async function openSummary() {
    if (summaryBusy) { summaryDialog.showModal(); return; }
    range.value = snapshot?.count ? 'unread' : 'today'; setRangeDates(); clearSummary();
    summaryDialog.showModal(); summaryContent.replaceChildren(); nextButton.hidden = true;
    summaryStatus.textContent = uiText("설정을 확인하는 중…"); summarizeButton.disabled = true;
    try {
      const value = await loadPrefs(true); if (!value || !summaryDialog.open) return;
      clearSummary();
    } catch (e) { summaryStatus.textContent = e.message; }
  }
  async function runSummary(token, append) {
    if (summaryBusy) return;
    const period = range.value !== 'unread';
    let request;
    try { request = period ? (token ? {start: null, end: null, snapshot: token} : periodRequest()) : {snapshot: token || snapshot?.token}; }
    catch (e) { summaryStatus.textContent = e.message; return; }
    if (!period && !request.snapshot) return;
    const gen = generation, roomVisit = visit, cid = current; summaryBusy = true;
    summaryReady();
    if (!append) { clearRecord(); summaryCount = 0; summaryContent.replaceChildren(); nextButton.hidden = true; resultRange.textContent = period ? uiText("{0} ~ {1}", startDate.value, endDate.value) : uiText("안 읽은 메시지"); }
    summarizeButton.disabled = true; nextButton.disabled = true; summaryStatus.textContent = uiText("대화를 요약하는 중…");
    try {
      const result = await api(base + '/conversations/' + cid + (period ? '/ai/period-summary' : '/ai/unread-summary'), 'POST', request);
      if (gen !== generation || roomVisit !== visit || cid !== current) return;
      if (!append) summaryContent.replaceChildren();
      if (result.count && (result.partial || append)) summaryContent.append(paragraph(uiText("{0} ~ {1}", summaryCount + 1, summaryCount + result.count) + ' · ' + uiText("대화 요약"), 'aiSummaryRange'));
      sourceIds.push(...result.sources.map(source => source.id));
      recordVersion++; recordPane.replaceChildren();
      if (sourceIds.length) recordPane.append(button('요약 수정·저장',editSummary));
      summaryCount += result.count;
      const heading = words(result.language); summaryContent.lang = result.language; summaryContent.dir = 'auto';
      Object.entries(result.sections).forEach(([name, entries]) => {
        if (!entries.length) return;
        const section = make('section'), h = make('h3'), ul = make('ul');
        h.textContent = heading[['highlights', 'decisions', 'actions', 'open_questions'].indexOf(name)];
        for (const entry of entries) {
          const li = make('li'); li.append(document.createTextNode(entry.text));
          for (const id of new Set(entry.message_ids)) {
            const source = result.sources.find(s => s.id === id), parentId = source?.parent_id || id;
            const cite = button('↗ ' + Math.abs(id), () => {
              summaryDialog.close();
              if (source?.kind === 'reply') { openThread(cid, parentId, Math.abs(id)); return; }
              const target = document.getElementById('message-' + parentId);
              if (target) { target.classList.add('searchTarget'); target.scrollIntoView({ block: 'center' }); }
              else selectRoom(cid, parentId);
            });
            cite.className = 'aiCitation'; cite.setAttribute('aria-label', source?.kind === 'reply' ? uiText("근거 답글 {0} 보기", Math.abs(id)) : uiText("근거 메시지 {0} 보기", id)); li.append(cite);
          }
          ul.append(li);
        }
        section.append(h, ul); summaryContent.append(section);
      });
      summaryStatus.textContent = !summaryCount ? (period ? uiText("선택한 기간에 요약할 대화가 없습니다.") : heading[6]) : uiText("{0}개 메시지를 요약했습니다.{1}", summaryCount, result.partial ? uiText(" 남은 {0}개는 이어서 요약할 수 있습니다.", result.total - result.count) : '');
      if (prefs?.summary_demo) summaryStatus.textContent = "로컬 테스트 요약 · " + summaryStatus.textContent;
      if (result.count && !Object.values(result.sections).some(entries => entries.length)) summaryStatus.textContent += uiText(" 정리할 결정이나 할 일이 없습니다.");
      nextButton.hidden = !result.next_snapshot; nextButton.onclick = () => runSummary(result.next_snapshot, true);
    } catch (e) { if (gen === generation && roomVisit === visit) summaryStatus.textContent = e.message; }
    finally {
      if (gen === generation && roomVisit === visit) { summaryBusy = false; summaryReady(); nextButton.disabled = false; }
    }
  }
  $('#feed').addEventListener('scroll', schedule, { passive: true });
  document.addEventListener('visibilitychange', schedule);
  window.messengerAI = { page, leaveRoom, reset };
  updateSummary();
})();
