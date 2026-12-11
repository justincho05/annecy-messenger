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
    .aiDialog select{display:block;width:100%;padding:10px;margin:8px 0 16px}
    .aiDialog label{display:block;margin:12px 0}.aiDialog label input{margin-right:8px}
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
  let translating = false, cooldown = 0, timer = null, summaryBusy = false;
  const cache = new Map(), rendered = new Map();
  const labels = {
    ko: ['주요 내용', '결정된 내용', '해야 할 일', '확인이 필요한 내용', '원문 보기', '원문 닫기', '요약할 안 읽은 메시지가 없습니다.'],
    en: ['Highlights', 'Decisions', 'Action items', 'Open questions', 'Show original', 'Hide original', 'No unread messages to summarize.'],
    vi: ['Nội dung chính', 'Quyết định', 'Việc cần làm', 'Câu hỏi còn mở', 'Xem bản gốc', 'Ẩn bản gốc', 'Không có tin nhắn chưa đọc.'],
    ru: ['Главное', 'Решения', 'Задачи', 'Открытые вопросы', 'Показать оригинал', 'Скрыть оригинал', 'Нет непрочитанных сообщений.'],
    fr: ['Points clés', 'Décisions', 'Actions à mener', 'Questions ouvertes', 'Voir l’original', 'Masquer l’original', 'Aucun message non lu à résumer.'],
    pl: ['Najważniejsze informacje', 'Decyzje', 'Zadania', 'Otwarte pytania', 'Pokaż oryginał', 'Ukryj oryginał', 'Brak nieprzeczytanych wiadomości.'],
  };
  const words = lang => labels[lang] || labels.en;
  const settings = dialog('언어 설정 / Language', 'ai-settings'), form = make('form'), language = make('select'), auto = make('input');
  language.id = 'ai-language'; auto.id = 'ai-auto'; auto.type = 'checkbox';
  const languageLabel = make('label'); languageLabel.htmlFor = language.id; languageLabel.textContent = '내 언어 / My language';
  const autoLabel = make('label'); autoLabel.append(auto, '자동 번역 / Automatically translate');
  const settingsStatus = paragraph(''); settingsStatus.setAttribute('role', 'status');
  const controls = make('div'); controls.className = 'controls';
  const save = make('button'); save.type = 'submit'; save.textContent = '저장 / Save';
  controls.append(save, button('닫기 / Close', () => settings.close()));
  form.append(languageLabel, language, autoLabel,
    paragraph('나에게 보이는 언어만 바뀝니다. 원래 메시지는 바뀌지 않아요.\nOnly your view changes. Original messages stay unchanged.', 'aiHint'),
    paragraph('자동 번역을 켜거나 요약을 누르면 해당 메시지의 텍스트가 OpenAI로 전송됩니다. 첨부파일 내용은 보내지 않습니다.\nTranslation and summaries send the relevant message text to OpenAI, without attachment contents.', 'aiHint'),
    settingsStatus, controls); settings.append(form);
  const nav = button('언어 / Language', openSettings); nav.className = 'featureNav'; setControlIcon(nav, 'language', '언어 / Language', true);
  $('.workspaceNav').insertBefore(nav, $('#openSearch'));
  const summaryButton = button('안 읽은 대화 요약', openSummary); setControlIcon(summaryButton, 'sparkle', '안 읽은 대화 요약', true);
  const serviceState = make('span'); serviceState.className = 'aiServiceState'; serviceState.setAttribute('role', 'status');
  const retry = button('번역 다시 시도', () => { cooldown = 0; serviceState.textContent = ''; retry.hidden = true; schedule(); }); retry.hidden = true;
  $('.featureTools').append(summaryButton, serviceState, retry);
  const summaryDialog = dialog('안 읽은 대화 요약', 'ai-summary');
  const summaryStatus = paragraph(''); summaryStatus.setAttribute('role', 'status');
  const summaryContent = make('div'); summaryContent.className = 'aiSummaryContent';
  const summaryControls = make('div'); summaryControls.className = 'controls';
  const summarizeButton = button('요약하기', () => runSummary(snapshot?.token, false));
  const nextButton = button('다음 메시지 요약', () => {}); nextButton.hidden = true;
  summaryControls.append(summarizeButton, nextButton, button('닫기', () => summaryDialog.close()));
  summaryDialog.append(paragraph('이 대화방에 들어올 때 안 읽었던 채팅 메시지를 요약합니다. 답글과 첨부파일 내용은 제외됩니다. 요약할 메시지와 작성자 이름·시각이 OpenAI에 전송됩니다. 요약은 나에게만 보이며, 원문으로 내용을 확인해 주세요.', 'aiHint'), summaryStatus, summaryContent, summaryControls);

  function restore() {
    for (const [p, item] of rendered) { p.classList.remove('aiSourceHidden'); item.node.remove(); }
    rendered.clear();
  }
  function reset() {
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
      prefs = value; serviceState.textContent = value.auto_translate && !value.available ? value.reason : '';
      updateSummary(); schedule(); return value;
    }).finally(() => { if (prefRequest === request) prefRequest = null; });
    prefRequest = request; return request;
  }
  async function openSettings() {
    settings.showModal(); settingsStatus.textContent = '불러오는 중…'; save.disabled = true;
    try {
      const value = await loadPrefs(true); if (!value) return;
      language.replaceChildren(...Object.entries(value.languages).map(([code, name]) => new Option(name, code)));
      language.value = value.language; auto.checked = value.auto_translate;
      settingsStatus.textContent = value.available ? '' : value.reason;
    } catch (e) { settingsStatus.textContent = e.message; } finally { save.disabled = !prefs; }
  }
  form.onsubmit = async event => {
    event.preventDefault(); save.disabled = true; const gen = generation;
    try {
      const value = await api(base + '/ai/preferences', 'POST', { language: language.value, auto_translate: auto.checked });
      if (gen !== generation) return;
      generation++; prefs = value; cache.clear(); restore(); cooldown = 0; retry.hidden = true;
      serviceState.textContent = value.auto_translate && !value.available ? value.reason : '';
      summaryDialog.close(); summaryBusy = false; settings.close(); updateSummary(); schedule();
    } catch (e) { if (gen === generation) settingsStatus.textContent = e.message; } finally { save.disabled = false; }
  };
  function leaveRoom() {
    visit++; snapshot = null; restore(); summaryDialog.close(); summaryContent.replaceChildren();
    summaryStatus.textContent = ''; summaryBusy = false; cooldown = 0; retry.hidden = true; updateSummary();
  }
  function updateSummary() {
    summaryButton.disabled = !user || current === null;
    summaryButton.setAttribute('aria-label', '안 읽은 대화 요약' + (snapshot ? ' · ' + snapshot.count + '개' : ''));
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
    translated.textContent = text; meta.className = 'aiTranslationMeta';
    const label = make('span'); label.textContent = 'AI · ' + (prefs.languages[prefs.language] || prefs.language).split(' · ')[0];
    original.id = 'ai-original-' + item.kind + '-' + item.id; original.className = 'aiOriginal'; original.dir = 'auto'; original.textContent = item.body; original.hidden = true;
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
  async function openSummary() {
    summaryDialog.showModal(); summaryContent.replaceChildren(); nextButton.hidden = true;
    summaryStatus.textContent = '설정을 확인하는 중…'; summarizeButton.disabled = true;
    try {
      const value = await loadPrefs(true); if (!value || !summaryDialog.open) return;
      summaryStatus.textContent = !snapshot ? '대화를 불러오는 중입니다. 잠시 후 다시 열어 주세요.' : !snapshot.count ? words(value.language)[6] : !value.available ? value.reason : '안 읽었던 메시지 ' + snapshot.count + '개 · 내 언어로 요약합니다.';
      summarizeButton.disabled = !snapshot?.count || !value.available || summaryBusy;
    } catch (e) { summaryStatus.textContent = e.message; }
  }
  async function runSummary(token, append) {
    if (!token || summaryBusy) return;
    const gen = generation, roomVisit = visit, cid = current; summaryBusy = true;
    summarizeButton.disabled = true; nextButton.disabled = true; summaryStatus.textContent = '대화를 요약하는 중…';
    try {
      const result = await api(base + '/conversations/' + cid + '/ai/unread-summary', 'POST', { snapshot: token });
      if (gen !== generation || roomVisit !== visit || cid !== current) return;
      if (!append) summaryContent.replaceChildren();
      const heading = words(result.language); summaryContent.lang = result.language; summaryContent.dir = 'auto';
      Object.entries(result.sections).forEach(([name, entries]) => {
        if (!entries.length) return;
        const section = make('section'), h = make('h3'), ul = make('ul');
        h.textContent = heading[['highlights', 'decisions', 'actions', 'open_questions'].indexOf(name)];
        for (const entry of entries) {
          const li = make('li'); li.append(document.createTextNode(entry.text));
          for (const id of new Set(entry.message_ids)) {
            const cite = button('↗ ' + id, () => {
              summaryDialog.close();
              const target = document.getElementById('message-' + id);
              if (target) { target.classList.add('searchTarget'); target.scrollIntoView({ block: 'center' }); }
              else selectRoom(cid, id);
            });
            cite.className = 'aiCitation'; cite.setAttribute('aria-label', '근거 메시지 ' + id + ' 보기'); li.append(cite);
          }
          ul.append(li);
        }
        section.append(h, ul); summaryContent.append(section);
      });
      summaryStatus.textContent = !result.count ? heading[6] : result.count + '개 메시지를 요약했습니다.' + (result.partial ? ' 남은 ' + (result.total - result.count) + '개는 이어서 요약할 수 있습니다.' : '');
      if (result.count && !Object.values(result.sections).some(entries => entries.length)) summaryStatus.textContent += ' 정리할 결정이나 할 일이 없습니다.';
      nextButton.hidden = !result.next_snapshot; nextButton.onclick = () => runSummary(result.next_snapshot, true);
    } catch (e) { if (gen === generation && roomVisit === visit) summaryStatus.textContent = e.message; }
    finally {
      if (gen === generation && roomVisit === visit) { summaryBusy = false; summarizeButton.disabled = !snapshot?.count || !prefs?.available; nextButton.disabled = false; }
    }
  }
  $('#feed').addEventListener('scroll', schedule, { passive: true });
  document.addEventListener('visibilitychange', schedule);
  window.messengerAI = { page, leaveRoom, reset };
  updateSummary();
})();
