/* Workspace-wide employee lookup; department and employee names remain original text. */
(() => {
  if (isMailWindow || composeWindow) return;
  const rail = $('aside'), chats = $('.workspaceNav'), tabs = make('div'), panel = make('div');
  tabs.id = 'sidebarTabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', uiText("탐색"));
  panel.id = 'teamDirectory'; panel.hidden = true; panel.setAttribute('role', 'tabpanel');
  chats.id = 'chatNavigation'; chats.setAttribute('role', 'tabpanel');
  const chatTab = make('button'), peopleTab = make('button');
  for (const [button, id, name, icon, target] of [[chatTab,'chatTab',uiText("대화"),'chat',chats],[peopleTab,'peopleTab',uiText("조직도"),'users',panel]]) {
    button.type = 'button'; button.id = id; setControlIcon(button, icon, name, true);
    button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', target.id); target.setAttribute('aria-labelledby', id); tabs.append(button);
  }
  chats.before(tabs); chats.after(panel);
  const search = make('input'), tree = make('div'), staff = make('div'), heading = make('h2'), status = make('p'), help = make('p');
  search.type = 'search'; search.id = 'employeeSearch'; search.placeholder = uiText("이름·팀·직무 검색"); search.setAttribute('aria-label', search.placeholder);
  tree.id = 'departmentTree'; tree.setAttribute('aria-label', uiText("부서 목록"));
  staff.id = 'teamEmployees'; staff.setAttribute('aria-label', uiText("직원 목록"));
  heading.id = 'selectedDepartment'; status.className = 'directoryStatus'; status.setAttribute('role', 'status');
  help.className = 'directoryHint'; help.textContent = uiText("직원을 누르면 1:1 대화가 열립니다.");
  panel.append(search, tree, heading, staff, status, help);
  let owner = '', data = null, signature = '', lastFetch = 0, loading = false, generation = 0, queued = false;
  let selected = 'root', opening = false;
  const collapsed = new Set();
  function showPeople(people) {
    chats.hidden = people; panel.hidden = !people;
    for (const [button, active] of [[chatTab,!people],[peopleTab,people]]) { button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1; }
    if (people) refresh(true);
  }
  chatTab.onclick = () => showPeople(false); peopleTab.onclick = () => showPeople(true);
  tabs.onkeydown = e => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault(); const people = e.key === 'End' || (e.key !== 'Home' && panel.hidden);
    showPeople(people); (people ? peopleTab : chatTab).focus();
  };
  $('#newdm').onclick = () => { showPeople(true); search.focus(); };
  search.oninput = () => render();
  function reset() {
    generation++; owner = ''; data = null; signature = ''; lastFetch = 0; loading = false; queued = false; opening = false;
    selected = 'root'; collapsed.clear(); search.value = ''; tree.replaceChildren(); staff.replaceChildren(); heading.textContent = status.textContent = '';
    showPeople(false);
  }
  function model() {
    const root = {id:'root', name:data.company, children:[], people:[], path:[]}, nodes = new Map([['root',root]]);
    const positions = new Set((data.positions || []).map(path=>JSON.stringify(path)));
    function ensure(path) {
      let parent = root;
      for (let i = 1; i <= path.length; i++) {
        const part = path.slice(0,i), id = JSON.stringify(part);
        if (!nodes.has(id)) { const node = {id, name:part.at(-1), path:part, children:[], people:[], parent}; nodes.set(id,node); parent.children.push(node); }
        parent = nodes.get(id);
      }
      return parent;
    }
    for (const path of data.departments) ensure(path);
    for (const person of data.items) {
      const dept = person.department.trim();
      let node;
      if (!dept) {
        if (!nodes.has('unassigned')) { const missing = {id:'unassigned',name:uiText("부서 미지정"),path:[],children:[],people:[],parent:root}; nodes.set('unassigned',missing); root.children.push(missing); }
        node = nodes.get('unassigned');
      } else {
        const known = data.departments.find(path => path.at(-1) === dept || path.join(' / ') === dept);
        node = ensure(known || dept.split('/').map(s=>s.trim()).filter(Boolean).slice(0,8));
      }
      // Individual positions list their own occupant; only departments roll up descendants.
      for (let parent = node; parent; parent = parent.parent) if (parent === node || !positions.has(parent.id)) parent.people.push(person);
    }
    return {root,nodes};
  }
  function render() {
    if (!data) return;
    const {root,nodes} = model(), query = search.value.trim().toLocaleLowerCase(uiLocale);
    if (!nodes.has(selected)) selected = 'root';
    const matches = person => [person.display_name,person.department,person.job].some(text => text.toLocaleLowerCase(uiLocale).includes(query));
    const visibleNode = node => !query || node.name.toLocaleLowerCase(uiLocale).includes(query) || node.people.some(matches) || node.children.some(visibleNode);
    const focused = document.activeElement?.closest('[data-department]'), focusKey = focused?.dataset.department, focusToggle = focused?.classList.contains('departmentExpand');
    function branch(node) {
      const item = make('li'), row = make('div'), label = make('button'), count = make('span'); row.className = 'departmentRow';
      if (node.children.length) {
        const expand = make('button'); expand.type = 'button'; expand.className = 'departmentExpand'; expand.dataset.department = node.id;
        expand.append(window.MessengerIcons.icon('chevron')); expand.setAttribute('aria-expanded', String(query || !collapsed.has(node.id) ? true : false));
        expand.setAttribute('aria-label', collapsed.has(node.id) ? uiText("{0} 펼치기",node.name) : uiText("{0} 접기",node.name));
        expand.onclick = () => { if (collapsed.has(node.id)) collapsed.delete(node.id); else collapsed.add(node.id); render(); }; row.append(expand);
      } else { const spacer = make('span'); spacer.className = 'departmentSpacer'; row.append(spacer); }
      label.type = 'button'; label.className = 'departmentName'; label.dataset.department = node.id; label.setAttribute('aria-pressed',String(selected === node.id));
      const name = make('span'); name.textContent = node.name; count.className = 'departmentCount'; count.textContent = '(' + node.people.length + ')'; label.append(name,count);
      label.title = node.path.join(' / ') || node.name;
      label.onclick = () => { selected = node.id; search.value = ''; render(); }; row.append(label); item.append(row);
      const children = node.children.filter(visibleNode);
      if (children.length && (query || !collapsed.has(node.id))) { const group = make('ul'); for (const child of children) group.append(branch(child)); item.append(group); }
      return item;
    }
    const list = make('ul'); list.className = 'departmentRoot'; list.append(branch(root)); tree.replaceChildren(list);
    const active = nodes.get(selected), people = query ? root.people.filter(matches) : active.people;
    heading.textContent = (query ? uiText("검색 결과") : active.name) + ' · ' + uiText("{0}명",people.length);
    staff.replaceChildren();
    for (const person of people) {
      const button = make('button'), avatar = make('span'), text = make('span'), name = make('strong'), job = make('small'), presence = make('span');
      button.type = 'button'; button.className = 'employeeRow'; button.disabled = opening;
      avatar.className = 'employeeInitial'; avatar.textContent = Array.from(person.display_name)[0] || '?'; avatar.setAttribute('aria-hidden','true');
      presence.className = 'employeePresence'; presence.dataset.presence = person.presence; presence.setAttribute('role','img');
      presence.setAttribute('aria-label',person.presence === 'online' ? uiText("접속 중") : person.presence === 'away' ? uiText("자리 비움") : uiText("오프라인"));
      avatar.append(presence); name.textContent = person.display_name + (person.id === data.me ? uiText(" (나)") : '');
      job.textContent = [person.job,query ? person.department : ''].filter(Boolean).join(' · '); job.hidden = !job.textContent; text.append(name,job);
      button.append(avatar,text,window.MessengerIcons.icon('chat')); button.setAttribute('aria-label',uiText("{0}님과 대화하기",person.display_name));
      button.onclick = () => openChat(person); staff.append(button);
    }
    if (!people.length) { const empty = make('p'); empty.className = 'directoryEmpty'; empty.textContent = query ? uiText("검색 결과가 없습니다.") : uiText("등록된 직원이 없습니다. 내 프로필에서 부서를 선택해 주세요."); staff.append(empty); }
    if (focusKey) [...tree.querySelectorAll('[data-department]')].find(e=>e.dataset.department===focusKey && e.classList.contains('departmentExpand')===focusToggle)?.focus({preventScroll:true});
  }
  async function openChat(person) {
    if (opening || !user) return;
    const account = loginName, gen = generation; opening = true; render(); status.textContent = uiText("대화를 여는 중…");
    try {
      const room = await api(base + (person.id === data.me ? '/personal-conversation' : '/direct-conversations'),'POST',person.id === data.me ? {} : {peer_id:person.id});
      if (account !== loginName || gen !== generation) return;
      await reloadLists(); if (account !== loginName || gen !== generation) return;
      selectRoom(room.id); field.focus(); status.textContent = '';
    } catch (e) { if (account === loginName && gen === generation) status.textContent = e.message; }
    finally { if (account === loginName && gen === generation) { opening = false; render(); } }
  }
  async function refresh(force = false) {
    if (!user) { if (owner) reset(); return; }
    if (owner !== loginName) { reset(); owner = loginName; }
    if (loading) { if (force) queued = true; return; }
    if (!force && Date.now()-lastFetch < 30000) return;
    const gen = generation, account = loginName; loading = true; lastFetch = Date.now();
    if (!data) status.textContent = uiText("직원 목록을 불러오는 중…");
    try {
      const result = await api(base+'/directory'); if (gen !== generation || account !== loginName) return;
      const next = JSON.stringify(result); data = result;
      if (next !== signature) { signature = next; render(); } status.textContent = '';
    } catch (e) { if (gen === generation && account === loginName) { status.textContent = e.message; if (e.status === 401 || e.status === 404) { data = null; tree.replaceChildren(); staff.replaceChildren(); heading.textContent = ''; } } }
    finally { if (gen === generation) { loading = false; if (queued) { queued = false; refresh(true); } } }
  }
  function departmentSelect(value) {
    if (!data || owner !== loginName) return null;
    const select = make('select'); select.add(new Option(uiText("부서를 선택하세요"),''));
    for (const path of data.departments) select.add(new Option(path.at(-1),path.at(-1)));
    if (value && ![...select.options].some(option=>option.value === value)) select.add(new Option(value,value));
    select.value = value; return select;
  }
  window.messengerDirectory = {refresh,reset,departmentSelect};
  showPeople(false);
})();
