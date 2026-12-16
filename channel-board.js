(() => {
  const el=(tag,cls='',text='')=>{
    const node=make(tag);
    node.className=cls;
    node.textContent=text;
    return node;
  };
  const button=(label,action,cls='')=>{
    const b=el('button',cls,uiText(label));
    b.type='button';
    b.onclick=action;
    return b;
  };
  const polls=boardPolls(el,button);
  const key=()=>Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
  const tabs=el('div','channelTabs');
  const chat=button('채팅',()=>toggle(false));
  const board=button('게시판',()=>toggle(true));
  const pane=el('div','channelBoard');
  tabs.hidden=pane.hidden=true;
  tabs.append(chat,board);
  $('.top').after(tabs,pane);
  const section=tabs.parentElement;
  let state=null;

  function toggle(on) {
    if (on && tabs.hidden) return;
    pane.hidden=!on;
    section.classList.toggle('viewingBoard',on);
    chat.setAttribute('aria-pressed',String(!on));
    board.setAttribute('aria-pressed',String(on));
    if (on) {
      if (!state) state=createBoard(current);
      state.refresh();
    } else refresh();
  }
  function reset() {
    state=null;
    tabs.hidden=pane.hidden=true;
    section.classList.remove('viewingBoard');
    pane.replaceChildren();
  }
  window.channelBoard={
    get active(){return !pane.hidden},
    sync(room){
      tabs.hidden=!room || room.kind==='direct' || room.is_personal;
      chat.setAttribute('aria-pressed',String(pane.hidden));
      board.setAttribute('aria-pressed',String(!pane.hidden));
    },
    reset,
    attach(files){state?.attach(files)}
  };
  setInterval(()=>{if(!pane.hidden && !document.hidden) state?.refresh()},5000);

  function createBoard(cid) {
    const path=base+'/conversations/'+cid;
    const url=path+'/board';
    const toolbar=el('div','boardBar');
    const status=el('span','boardStatus',uiText('불러오는 중…'));
    status.setAttribute('role','status');
    const write=button('＋ 글쓰기',()=>edit(true),'boardPrimary');
    const vote=button('투표 만들기',()=>edit(true,true),'boardSecondary');
    const poll=polls.editor(()=>{requestKey=key()});
    toolbar.append(status,vote,write);
    const form=el('form','boardEditor');
    form.hidden=true;
    const title=el('input'), body=el('textarea');
    for (const [node,label,max] of [[title,'제목',120],[body,'내용을 입력하세요',10000]]) {
      node.placeholder=uiText(label);
      node.setAttribute('aria-label',node.placeholder);
      node.maxLength=max;
      node.required=true;
      node.dir='auto';
    }
    const picker=el('input');
    picker.type='file';picker.multiple=true;picker.hidden=true;
    const pick=button('파일 첨부',()=>picker.click(),'boardSecondary');
    const files=el('div','boardFiles');
    const actions=el('div','boardActions');
    const submit=el('button','boardPrimary',uiText('게시하기'));
    const cancel=button('취소',()=>edit(false),'boardSecondary');
    const error=el('p','boardError');
    error.setAttribute('role','alert');
    actions.append(pick,el('small','',uiText('파일당 30MB · 합계 100MB')),cancel,submit);
    form.append(title,body,poll.box,picker,files,error,actions);
    const list=el('div','boardList');
    const more=button('이전 게시글 더 보기',()=>load(true),'boardSecondary boardMore');
    more.hidden=true;
    pane.replaceChildren(toolbar,form,list,more);
    pane.scrollTop=0;
    let attachments=[],requestKey=key(),last=null,newest=null,busy=false,again=false;
    const cards=new Map();
    const view={refresh:()=>load(false),attach};
    function edit(open,isPoll=false) {
      if (!open) {
        form.reset();attachments=[];files.replaceChildren();error.textContent='';requestKey=key();
      }
      poll.open(isPoll);
      form.classList.toggle('writingPoll',isPoll);
      title.placeholder=uiText(isPoll?'투표 제목':'제목');
      body.placeholder=uiText(isPoll?'설명 (선택)':'내용을 입력하세요');
      for(const input of [title,body]) input.setAttribute('aria-label',input.placeholder);
      body.required=!isPoll;
      submit.textContent=uiText(isPoll?'투표 게시':'게시하기');
      vote.hidden=write.hidden=open;
      form.hidden=!open;
      pane.scrollTop=0;
      if(open) title.focus();
    }
    function paintFiles() {
      requestKey=key();
      files.replaceChildren(...attachments.map((f,i)=>{
        const chip=el('span','boardChip',f.name+' · '+attachmentSize(f.size));
        const remove=button('×',()=>{attachments.splice(i,1);paintFiles()});
        remove.setAttribute('aria-label',uiText('{0} 삭제',f.name));
        chip.append(remove);
        return chip;
      }));
    }
    function attach(incoming) {
      if (submit.disabled || !incoming.length) return;
      if (form.hidden) edit(true);
      const next=attachments.concat(incoming);
      if(next.length>100 || next.some(f=>f.size>30*1024**2) || next.reduce((n,f)=>n+f.size,0)>100*1024**2) {
        error.textContent=uiText('파일당 30MB, 합계 100MB, 최대 100개까지 첨부할 수 있습니다.');
        return;
      }
      error.textContent='';
      attachments=next;
      paintFiles();
    }
    picker.onchange=()=>{attach(Array.from(picker.files));picker.value=''};
    form.oninput=()=>{requestKey=key()};
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled) return;
      const post={title:title.value.trim(),body:body.value.trim(),key:requestKey};
      if(!poll.box.hidden) {
        try {post.poll=poll.value()} catch(e){error.textContent=e.message;return}
        if(!post.body) post.body=post.title;
      }
      if(!post.title || !post.body){error.textContent=uiText('제목과 내용을 입력하세요.');return}
      for(const control of form.elements) control.disabled=true;
      submit.textContent=uiText('게시 중…');
      error.textContent='';
      try {
        if(!attachments.length) await api(url,'POST',post);
        else {
          const meta=new Blob([JSON.stringify({...post,files:attachments.map(({name,size})=>({name,size}))})]);
          const res=await fetch(path+'/board-files',{method:'POST',headers:{
            'X-CSRF-Token':csrf,'X-Board-Metadata-Length':String(meta.size)
          },body:new Blob([meta,...attachments])});
          if(!res.ok) throw Error((await res.json()).error.message);
        }
        if(state!==view) return;
        edit(false);
        await load(false);
      } catch(e){error.textContent=e.message}
      finally {
        for(const control of form.elements) control.disabled=false;
        submit.textContent=uiText(poll.box.hidden?'게시하기':'투표 게시');
      }
    };
    function byline(item) {
      const line=el('div','boardAuthor',item.author);
      const time=el('time','',new Date(item.created_at).toLocaleString(uiLocale,{dateStyle:'medium',timeStyle:'short'}));
      time.dateTime=item.created_at;
      line.append(time);
      return line;
    }
    function card(post) {
      const box=el('div','boardCard');
      const content=el('p','boardBody',post.body);
      content.dir='auto';
      const heading=el('h3','',post.title);
      heading.dir='auto';
      box.append(heading,byline(post));
      if(!post.poll || post.body!==post.title) box.append(content);
      if(post.files.length) {
        const row=el('div','boardFiles');
        for(const f of post.files) row.append(filePreview(cid,f.id,f,path+'/board-files/'+f.id));
        box.append(row);
      }
      const updatePoll=post.poll && polls.mount(box,url+'/'+post.id,post.poll);
      const comments=el('div','boardComments');
      comments.hidden=true;
      const thread=el('div');
      const commentForm=el('form','boardReply');
      const input=el('textarea');
      input.required=true;input.maxLength=4000;input.rows=1;input.dir='auto';
      input.placeholder=uiText('댓글을 입력하세요');
      input.setAttribute('aria-label',input.placeholder);
      const send=el('button','boardPrimary',uiText('등록'));
      const note=el('p','boardError');
      note.setAttribute('role','alert');
      commentForm.append(input,send);
      comments.append(thread,commentForm,note);
      let after=0,commentKey=key(),count=post.comments,pending=null;
      const expand=button('',()=>{
        comments.hidden=!comments.hidden;
        update(count);
        if(!comments.hidden) read();
      },'boardExpand');
      function update(n,pollState) {
        if(pollState) updatePoll?.(pollState);
        count=Math.max(n,thread.childElementCount);
        expand.textContent=uiText('댓글 {0}개',count)+(comments.hidden?'  ▾':'  ▴');
        expand.setAttribute('aria-expanded',String(!comments.hidden));
        if(!comments.hidden && count>thread.childElementCount && !pending) read();
      }
      function read() {
        if(pending) return pending;
        pending=(async()=>{
          let page;
          do {
            page=await api(url+'/'+post.id+'/comments'+(after?'?after='+after:''));
            if(state!==view) return;
            for(const item of page.items) {
              const reply=el('div','boardComment');
              reply.append(byline(item),el('p','boardBody',item.body));
              thread.append(reply);
              after=item.id;
            }
          } while(page.more);
          update(thread.childElementCount);
        })().catch(e=>{note.textContent=e.message}).finally(()=>{pending=null});
        return pending;
      }
      input.oninput=()=>{commentKey=key()};
      input.onkeydown=e=>{
        if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();commentForm.requestSubmit()}
      };
      commentForm.onsubmit=async e=>{
        e.preventDefault();
        if(send.disabled || !input.value.trim())return;
        send.disabled=input.disabled=true;
        note.textContent='';
        try {
          await api(url+'/'+post.id+'/comments','POST',{body:input.value.trim(),key:commentKey});
          input.value='';commentKey=key();
          if(pending) await pending;
          if(state===view) await read();
        } catch(err){note.textContent=err.message}
        finally {send.disabled=input.disabled=false;input.focus()}
      };
      box.append(expand,comments);
      update(count);
      return {box,update};
    }
    async function load(older) {
      if(busy) {again=true;return}
      busy=true;
      more.disabled=true;
      try {
        const incremental=!older && newest!==null;
        const query=older?'?before='+last:incremental?'?after='+newest+'&from='+last:'';
        const page=await api(url+query);
        if(state!==view)return;
        for(const row of page.counts) cards.get(row.id)?.update(row.comments,row.poll);
        if(incremental) {
          page.items.reverse();
          again ||= page.more;
        }
        if(!older && page.items.length) newest=page.items[0].id;
        const batch=document.createDocumentFragment();
        for(const post of page.items) {
          if(cards.has(post.id)) cards.get(post.id).update(post.comments,post.poll);
          else {
            const entry=card(post);
            cards.set(post.id,entry);
            batch.append(entry.box);
          }
        }
        if(older || last===null) {
          list.append(batch);
          last=page.items.at(-1)?.id??null;
          more.hidden=!page.more;
        } else list.prepend(batch);
        status.textContent=cards.size?uiText('최신글 순'):uiText('아직 게시글이 없습니다.');
      } catch(e) {
        if(state!==view)return;
        if(e.status===404 || e.status===401){reset();refresh()}
        else status.textContent=e.message;
      } finally {
        busy=false;more.disabled=false;
        if(again && state===view && !pane.hidden) {again=false;void load(false)}
      }
    }
    return view;
  }
})();
