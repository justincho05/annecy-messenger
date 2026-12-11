/* Consistent dialog chrome around the existing forms; no employee content is rewritten. */
(() => {
  let serial = 0;
  const sidePanels = new Set(['sharedMedia', 'presenceDialog', 'library', 'thread', 'ai-summary']);
  function enhance(dialog) {
    if (dialog.dataset.surface || dialog.classList.contains('channelMenu')) return;
    const title = dialog.querySelector('h2');
    if (!title) return;
    dialog.dataset.surface = 'true'; dialog.classList.add('saiDialog');
    if (!dialog.id) dialog.id = 'surface-' + (++serial);
    if (!title.id) title.id = dialog.id + '-title';
    dialog.setAttribute('aria-labelledby', title.id);
    dialog.classList.toggle('sidePanel', sidePanels.has(dialog.id));
    const header = make('div'); header.className = 'surfaceHeader';
    const closeLabel = uiText("닫기");
    let close = [...dialog.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === closeLabel || b.textContent.trim() === closeLabel);
    if (!close) {
      close = make('button'); close.onclick = () => {
        const cancel = dialog.querySelector('#cancel,#cancelChannelName');
        if (cancel) cancel.click(); else dialog.close();
      };
    }
    close.type = 'button'; setControlIcon(close, 'close', closeLabel); close.classList.add('surfaceClose');
    header.append(title, close);
    const body = make('div'); body.className = 'surfaceBody';
    body.append(...dialog.childNodes); dialog.append(header, body);
    const footer = make('div'); footer.className = 'surfaceFooter';
    let actions = null;
    if (['ai-settings','notificationSettings','conversationNotifications','ai-summary'].includes(dialog.id)) actions = body.querySelector('.controls');
    if (dialog.id === 'channelNameDialog') actions = body.querySelector('.channelNameActions');
    const form = actions?.closest('form') || body.querySelector('#action,#visibilityForm');
    if (form) {
      if (!form.id) form.id = dialog.id + '-form';
      const controls = actions ? [...actions.querySelectorAll('button')] : [...form.children].filter(e => e.tagName === 'BUTTON');
      for (const control of controls) {
        control.setAttribute('form', form.id);
        if (control.type === 'submit') control.classList.add('primaryAction');
        footer.append(control);
      }
      if (actions) actions.remove();
    } else if (actions) {
      footer.append(...actions.children); actions.remove();
      footer.querySelector('button')?.classList.add('primaryAction');
    }
    if (footer.childElementCount) dialog.append(footer);
    // Profile fields arrive asynchronously after the panel has opened.
    if (dialog.id === 'directory') {
      footer.hidden = true; dialog.append(footer);
      new MutationObserver(() => {
        const profileForm = body.querySelector('#profileForm');
        if (!profileForm) { footer.replaceChildren(); footer.hidden = true; return; }
        const save = profileForm.querySelector('.profileSave');
        if (save) {
          save.setAttribute('form', profileForm.id); save.classList.add('primaryAction');
          footer.replaceChildren(save); footer.hidden = false;
        }
      }).observe(body, {childList:true,subtree:true});
    }
    // Keep channel creation's submit button after Cancel, regardless of DOM wrapping.
    if (form?.id === 'action') footer.querySelector('#confirm')?.classList.add('primaryAction');
    const focusTitle = () => { if (dialog.open) { title.tabIndex = -1; title.focus({preventScroll:true}); } };
    dialog.addEventListener('beforetoggle', event => {
      if (event.newState === 'closed' && dialog.open) dialog.style.setProperty('--surface-exit-height', dialog.getBoundingClientRect().height + 'px');
    });
    // Native dialog retains Escape, focus trapping, and return-focus behavior.
    dialog.addEventListener('toggle', event => { if (event.newState === 'open' && dialog.id !== 'searchDialog') focusTitle(); });
  }
  document.querySelectorAll('dialog').forEach(enhance);
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === 1 && node.matches('dialog')) enhance(node);
    }
  }).observe(document.body, {childList:true});

  if (isMailWindow || composeWindow) return;
  // Contextual channel actions belong under More, leaving room for the channel title.
  const top = $('.top'), menu = make('div'), more = make('button');
  menu.id = 'roomActionsMenu'; menu.setAttribute('popover', 'auto'); menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', uiText("더 보기"));
  more.id = 'roomMore'; more.type = 'button'; setControlIcon(more, 'more', uiText("더 보기"));
  more.setAttribute('aria-controls', menu.id); more.setAttribute('aria-expanded', 'false');
  const roomIcons = {openConversationMedia:'image',openConversationNotifications:'bell',openConversationPresence:'users',openPins:'pin',renameChannel:'pencil'};
  for (const id of ['openConversationMedia','openPins','openConversationPresence','openConversationNotifications','renameChannel','changeVisibility','invitePeer','removePeer']) {
    const original = $('#'+id); if (!original) continue;
    if (roomIcons[id]) setControlIcon(original, roomIcons[id], original.getAttribute('aria-label') || original.textContent.trim(), true);
    menu.append(original);
  }
  menu.append($('#liveSummary'));
  // The legacy updater still toggles its toolbar; detach it after moving every control.
  $('.featureTools').remove();
  top.append(more); document.body.append(menu);
  function position() {
    const rect = more.getBoundingClientRect();
    menu.style.left = Math.max(12, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 12)) + 'px';
    menu.style.top = Math.max(12, Math.min(rect.bottom + 8, innerHeight - menu.offsetHeight - 12)) + 'px';
  }
  more.onclick = () => { menu.togglePopover(); if (menu.matches(':popover-open')) position(); };
  menu.addEventListener('toggle', () => more.setAttribute('aria-expanded', String(menu.matches(':popover-open'))));
  menu.addEventListener('click', e => { if (e.target.closest('button')) { menu.hidePopover(); more.focus({preventScroll:true}); } }, {capture:true});
  window.addEventListener('resize', () => { if (menu.matches(':popover-open')) menu.hidePopover(); });
  function updateMore() { more.hidden = ![...menu.querySelectorAll('button')].some(button => !button.hidden); }
  new MutationObserver(updateMore).observe(menu, {subtree:true,attributes:true,attributeFilter:['hidden']}); updateMore();
  // Keep the familiar search entry at the top of the sidebar.
  $('.workspaceNav').prepend($('#openSearch'));
})();
