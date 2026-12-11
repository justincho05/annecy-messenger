/* One entry point per global action; existing handlers keep ownership of the data. */
(() => {
  if (isMailWindow || composeWindow) return;
  const shell = $('main'); shell.id = 'messengerShell';
  const rail = shell.querySelector('aside'), brand = rail.querySelector('header');
  const masthead = make('div'); masthead.id = 'workspaceMasthead';
  const assistant = make('button'); assistant.type = 'button'; assistant.id = 'aiLauncher';
  setControlIcon(assistant, 'sparkle', uiText("AI 도우미"));
  assistant.setAttribute('popovertarget', 'aiToolsMenu');
  assistant.setAttribute('aria-controls', 'aiToolsMenu');
  assistant.setAttribute('aria-expanded', 'false');
  assistant.setAttribute('aria-haspopup', 'dialog');
  masthead.append(brand, assistant); shell.before(masthead);

  $('.top').append($('#renameChannel'));
  const welcome = make('div'); welcome.id = 'conversationWelcome';
  const welcomeMark = make('span'); welcomeMark.className = 'welcomeMark'; welcomeMark.append(window.MessengerIcons.icon('chat'));
  const welcomeTitle = make('h2'); welcomeTitle.textContent = uiText("새 대화를 시작하세요");
  const welcomeHint = make('p'); welcomeHint.textContent = uiText("메시지를 보내거나 왼쪽에서 대화방을 선택하세요.");
  welcome.append(welcomeMark, welcomeTitle, welcomeHint); $('#messages').before(welcome);
  const showWelcome = () => { welcome.hidden = Boolean($('#messages').childElementCount); };
  new MutationObserver(showWelcome).observe($('#messages'), {childList:true}); showWelcome();

  const toolbar = $('.featureTools');
  const panel = make('div'); panel.id = 'aiToolsMenu'; panel.setAttribute('popover', 'auto');
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', 'aiToolsTitle');
  const title = make('h2'); title.id = 'aiToolsTitle'; title.textContent = uiText("AI 도우미"); panel.append(title);
  const hint = text => { const p = make('p'); p.className = 'aiToolHint'; p.textContent = text; return p; };
  const language = $('#openLanguageSettings'), summary = $('#summarizeUnread');
  const languageCard = make('div'); languageCard.className = 'aiMenuItem';
  const languageState = make('p'); languageState.className = 'aiMenuState';
  let languageName = uiLanguage;
  try { languageName = new Intl.DisplayNames([uiLocale], {type:'language'}).of(uiLocale); } catch {}
  languageCard.append(language, hint(uiText("자동 번역과 메뉴 언어를 설정하세요.")), languageState);
  document.addEventListener('messenger:language-preferences', event => {
    languageState.textContent = languageName + ' · ' + uiText("자동 번역") + ' ' + (event.detail.auto_translate ? uiText("켜짐") : uiText("꺼짐"));
  });
  const summaryCard = make('div'); summaryCard.className = 'aiMenuItem';
  const service = toolbar.querySelector('.aiServiceState'), retry = $('#retryAITranslation');
  summaryCard.append(summary, hint([uiText("안 읽은 메시지"), uiText("오늘"), uiText("최근 7일"), uiText("기간 선택")].join(' · ')), service, retry);
  panel.append(languageCard, summaryCard); document.body.append(panel);
  // Ordinary chat tools remain available from the channel's More menu.
  toolbar.hidden = true;

  function positionMenu() {
    const rect = assistant.getBoundingClientRect();
    const left = Math.min(rect.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 12);
    panel.style.left = Math.max(12, left) + 'px';
    panel.style.top = Math.max(12, Math.min(rect.bottom + 10, innerHeight - panel.offsetHeight - 12)) + 'px';
  }
  panel.addEventListener('toggle', event => {
    const open = event.newState === 'open'; assistant.setAttribute('aria-expanded', String(open));
    if (open) { positionMenu(); language.focus({preventScroll:true}); }
  });
  // Dismiss first so the feature dialog returns focus to the visible AI launcher.
  panel.addEventListener('click', event => {
    if (event.target.closest('button')) { panel.hidePopover(); assistant.focus({preventScroll:true}); }
  }, {capture:true});
  window.addEventListener('resize', () => { if (panel.matches(':popover-open')) positionMenu(); });
})();
