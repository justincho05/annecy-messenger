/* Presentation only: reuse the messenger's existing controls and event handlers. */
(() => {
  if (isMailWindow || composeWindow) return;
  const shell = $('main'); shell.id = 'messengerShell';
  const rail = shell.querySelector('aside'), brand = rail.querySelector('header');
  const masthead = make('div'); masthead.id = 'workspaceMasthead';
  const navigation = make('nav'); navigation.className = 'workspaceTabs';
  const actions = make('div'); actions.className = 'workspaceActions';
  const action = (label, icon, run, visible = false) => {
    const b = make('button'); b.type = 'button'; setControlIcon(b, icon, label, visible); b.onclick = run; return b;
  };
  const chat = action(uiText("메신저"), 'mail', () => field.focus(), true); chat.classList.add('workspaceCurrent');
  const assistant = action(uiText("AI 도우미"), 'sparkle', () => toggleTools(), true);
  assistant.setAttribute('aria-controls', 'workspaceTools');
  navigation.append(chat, action(uiText("쪽지함"), 'note', () => $('#openNotes').click(), true), assistant);
  actions.append(action(uiText("언어 / Language"), 'language', () => $('#openLanguageSettings').click()),
    action(uiText("알림 설정"), 'settings', () => $('#openNotificationSettings').click()),
    action(uiText("내 프로필 수정"), 'users', () => $('#myProfile').click()));
  masthead.append(brand, navigation, actions); shell.before(masthead);

  // Keep the channel title in the header and its rename control available on mobile.
  $('.top').append($('#renameChannel'));
  const welcome = make('div'); welcome.id = 'conversationWelcome';
  const welcomeMark = make('span'); welcomeMark.className = 'welcomeMark'; welcomeMark.append(window.MessengerIcons.icon('sparkle'));
  const welcomeTitle = make('h2'); welcomeTitle.textContent = uiText("새 대화를 시작하세요");
  const welcomeHint = make('p'); welcomeHint.textContent = uiText("메시지를 보내거나 왼쪽에서 대화방을 선택하세요.");
  welcome.append(welcomeMark, welcomeTitle, welcomeHint); $('#messages').before(welcome);
  const showWelcome = () => { welcome.hidden = Boolean($('#messages').childElementCount); };
  new MutationObserver(showWelcome).observe($('#messages'), {childList:true}); showWelcome();

  const panel = make('div'); panel.id = 'workspaceTools'; panel.tabIndex = -1;
  const panelHeading = make('div'); panelHeading.className = 'workspaceToolsHeading';
  const title = make('h2'); title.textContent = uiText("AI 도우미");
  const panelClose = action(uiText("닫기"), 'close', () => toggleTools(false)); panelClose.classList.add('toolsClose');
  panelHeading.append(title, panelClose); panel.append(panelHeading); shell.append(panel);
  const shade = make('button'); shade.type = 'button'; shade.id = 'toolsShade'; shade.setAttribute('aria-label', uiText("닫기")); shade.onclick = () => toggleTools(false); shade.hidden = true; shell.append(shade);
  const wide = window.matchMedia('(min-width:861px)');
  function toggleTools(open) {
    const expanded = wide.matches || (open ?? !shell.classList.contains('toolsOpen'));
    shell.classList.toggle('toolsOpen', !wide.matches && expanded); shade.hidden = wide.matches || !expanded;
    assistant.setAttribute('aria-expanded', String(expanded));
    if (expanded) panel.focus(); else assistant.focus();
  }
  function resize() { shell.classList.remove('toolsOpen'); shade.hidden = true; assistant.setAttribute('aria-expanded', String(wide.matches)); }
  wide.addEventListener('change', resize); resize();
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && shell.classList.contains('toolsOpen')) toggleTools(false); });

  const card = (cls) => { const el = make('div'); el.className = 'workspaceToolCard ' + cls; return el; };
  const hint = text => { const p = make('p'); p.className = 'workspaceToolHint'; p.textContent = text; return p; };
  const toolbar = $('.featureTools');
  const summary = $('#summarizeUnread'), service = toolbar.querySelector('.aiServiceState'), retry = $('#retryAITranslation');
  const summaryCard = card('summaryTool'); summaryCard.append(summary, hint(uiText("안 읽은 대화의 핵심 내용을 한눈에 확인하세요.")), service, retry);
  const languageCard = card('languageTool');
  const languageAction = action(uiText("내 언어로 대화하기"), 'language', () => $('#openLanguageSettings').click(), true);
  const languageState = make('div'); languageState.className = 'workspaceLanguageState';
  let languageName = uiLanguage;
  try { languageName = new Intl.DisplayNames([uiLocale], {type:'language'}).of(uiLocale); } catch {}
  const languageBadge = make('span'); languageBadge.textContent = languageName;
  const translationState = make('span'); translationState.className = 'translationState';
  languageState.append(languageBadge, translationState);
  languageCard.append(languageAction, hint(uiText("자동 번역과 메뉴 언어를 설정하세요.")), languageState);
  document.addEventListener('messenger:language-preferences', event => {
    translationState.textContent = uiText("자동 번역") + ' · ' + (event.detail.auto_translate ? uiText("켜짐") : uiText("꺼짐"));
    translationState.dataset.enabled = String(event.detail.auto_translate);
  });
  const roomCard = card('conversationTool'), roomTitle = make('h3'); roomTitle.textContent = uiText("대화 도구");
  const roomActions = make('div'); roomActions.className = 'workspaceRoomActions';
  roomActions.append($('#openConversationMedia'), $('#openConversationNotifications'), $('#openConversationPresence'));
  roomCard.append(roomTitle, roomActions, $('#liveSummary'));
  toolbar.replaceChildren(summaryCard, languageCard, roomCard); panel.append(toolbar);
})();
