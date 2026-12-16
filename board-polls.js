// Channel boards supply the same controls and request helper used for ordinary posts.
function boardPolls(el,button) {
  function editor(changed) {
    const box=el('fieldset','pollEditor');
    box.hidden=true;
    const rows=el('div','pollOptions');
    const add=button('＋ 항목 추가',()=>append(true),'boardSecondary');
    const options=el('div','pollSettings');
    function setting(text,type) {
      const label=el('label'), input=el('input');
      input.type=type;
      label.append(input,uiText(text));
      options.append(label);
      return input;
    }
    const multiple=setting('복수 선택','checkbox');
    const anonymous=setting('익명 투표','checkbox');
    const ends=setting('마감 시간 (선택)','datetime-local');
    const hint=el('small');
    anonymous.onchange=()=>{
      hint.textContent=uiText(anonymous.checked?'참여자 이름은 결과에 표시되지 않습니다.':'각 항목에 투표한 사람의 이름이 공개됩니다.');
    };
    box.append(el('legend','','투표 항목'),rows,add,options,hint);
    function refreshOptions() {
      Array.from(rows.children).forEach((row,i)=>{
        const input=row.firstChild;
        input.placeholder=uiText('항목 {0}',i+1);
        input.setAttribute('aria-label',input.placeholder);
        row.lastChild.hidden=rows.childElementCount<=2;
        row.lastChild.setAttribute('aria-label',uiText('항목 {0} 삭제',i+1));
      });
      add.hidden=rows.childElementCount>=10;
      changed();
    }
    function append(focus) {
      const row=el('div'),input=el('input');
      input.required=true;input.maxLength=100;input.dir='auto';
      row.append(input,button('×',()=>{row.remove();refreshOptions()},'pollRemove'));
      rows.append(row);
      refreshOptions();
      if(focus) input.focus();
    }
    function open(enabled) {
      box.hidden=!enabled;
      rows.replaceChildren();
      if(enabled) {
        append(false);append(false);
        anonymous.onchange();
      }
    }
    function value() {
      const choices=Array.from(rows.querySelectorAll('input'),i=>i.value.trim().normalize());
      if(choices.some(s=>!s)) throw Error(uiText('빈 항목을 입력하거나 삭제하세요.'));
      if(new Set(choices.map(s=>s.toLowerCase())).size!==choices.length) throw Error(uiText('중복된 투표 항목이 있습니다.'));
      const ends_at=ends.value?new Date(ends.value).getTime():null;
      if(ends_at!==null && !(ends_at>Date.now())) throw Error(uiText('마감은 현재보다 나중으로 설정하세요.'));
      return {choices,multiple:multiple.checked,anonymous:anonymous.checked,ends_at};
    }
    return {box,open,value};
  }

  function mount(box,url,initial) {
    const root=el('div','boardPoll'), meta=el('div','pollMeta');
    const counts=el('strong'), info=el('span');
    meta.append(counts,info);
    const actions=el('div','pollActions'),note=el('p','boardError');
    note.setAttribute('role','status');
    const submit=button('투표하기',()=>save('vote',{picks:selection()}),'boardPrimary');
    const withdraw=button('투표 취소',()=>save('vote',{picks:[]}),'boardSecondary');
    const close=button('투표 마감',()=>{
      if(confirm(uiText('투표를 마감할까요? 마감 후에는 변경할 수 없습니다.'))) save('close-poll',{});
    },'boardSecondary');
    actions.append(submit,withdraw,close);
    root.append(meta);
    const rows=initial.choices.map(({label},i)=>{
      const line=el('label','pollRow'), bar=el('span','pollBar'), input=el('input');
      input.type=initial.multiple?'checkbox':'radio';
      input.name='poll-'+initial.id;
      input.setAttribute('aria-label',label);
      input.onchange=()=>{note.textContent='';controls()};
      const result=el('strong'), voters=el('small','pollNames');
      line.append(bar,input,el('span','pollLabel',label),result);
      root.append(line,voters);
      return {input,bar,result,voters};
    });
    root.append(note,actions);
    box.append(root);
    let currentPoll,busy=false;
    const selection=()=>rows.flatMap(({input},i)=>input.checked?[i]:[]);
    const same=(a,b)=>a.length===b.length && a.every((n,i)=>n===b[i]);
    function controls() {
      const p=currentPoll, picks=selection();
      actions.hidden=p.closed;
      submit.textContent=uiText(p.mine.length?'투표 변경':'투표하기');
      submit.disabled=busy||!picks.length||same(picks,p.mine);
      withdraw.hidden=!p.mine.length;
      close.hidden=!p.owner;
      withdraw.disabled=close.disabled=busy;
      for(const row of rows) row.input.disabled=busy||p.closed;
    }
    function update(p,force=false) {
      if(!p || (currentPoll && (p.revision<currentPoll.revision || (currentPoll.closed&&!p.closed)))) return;
      const sync=force || !currentPoll || p.closed || !same(currentPoll.mine,p.mine);
      currentPoll=p;
      counts.textContent=uiText(p.closed?'마감 · {0}명 참여':'진행 중 · {0}명 참여',p.participants);
      info.textContent=[uiText(p.multiple?'복수 선택':'단일 선택'),uiText(p.anonymous?'익명 투표':'기명 투표'),
        !p.closed && p.ends_at ? uiText('{0} 마감',new Date(p.ends_at).toLocaleString(uiLocale,{dateStyle:'medium',timeStyle:'short'})):''].filter(Boolean).join(' · ');
      p.choices.forEach((choice,i)=>{
        const row=rows[i];
        if(sync) row.input.checked=p.mine.includes(i);
        const percent=p.participants?Math.round(100*choice.count/p.participants):0;
        row.bar.style.width=percent+'%';
        row.result.textContent=uiText('{0}표 · {1}%',choice.count,percent);
        row.voters.textContent=choice.voters?.join(', ')||'';
      });
      controls();
    }
    async function save(action,payload) {
      if(busy||currentPoll.closed) return;
      busy=true;controls();note.textContent='';
      try {update(await api(url+'/'+action,'POST',payload),true)}
      catch(e){note.textContent=e.message}
      finally {busy=false;controls()}
    }
    update(initial);
    return update;
  }
  return {editor,mount};
}
