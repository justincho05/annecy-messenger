const summaryDialog = $('#summaryDialog'), summaryBody = $('#summaryContent'), summaryStatus = $('#summaryStatus');
let summaryEntry = Promise.resolve(null), summarySequence = 0;
function summaryUrl(room, path) { return base+'/conversations/'+room+'/'+path }
function summaryEnter(room) {
  summaryDialog.close();
  summarySequence++;
  $('#summaryStart').hidden = $('#summaryHistory').hidden = !room;
  summaryEntry = room ? api(summaryUrl(room,'summary-unread')).catch(()=>null) : Promise.resolve(null);
}
function summaryOpen(history) {
  const room = current, sequence = ++summarySequence;
  summaryBody.replaceChildren();
  summaryStatus.textContent = '';
  $('#summaryHeading').textContent = history ? '요약 기록' : 'AI 요약';
  $('#summaryOptions').hidden = history;
  $('#makeSummary').disabled = false;
  summaryDialog.showModal();
  return {room, active:()=>current===room && sequence===summarySequence && summaryDialog.open};
}
$('#summaryMode').onchange = ()=>{ $('#summaryDates').hidden = $('#summaryMode').value!=='dates' };
$('#summaryClose').onclick = ()=>summaryDialog.close();
$('#summaryStart').onclick = ()=>{
  const state = summaryOpen(false);
  $('#summaryMode').value='today'; $('#summaryDates').hidden=true;
  $('#makeSummary').onclick = async ()=>{
    const mode=$('#summaryMode').value, button=$('#makeSummary');
    button.disabled=true; summaryStatus.textContent='초안을 만드는 중입니다…';
    try {
      const snapshot=await summaryEntry;
      if (!state.active()) return;
      if (mode==='unread' && !snapshot) throw new Error('입장 시 읽음 위치를 확인하지 못했습니다. 방을 다시 열어 주세요.');
      const draft=await api(summaryUrl(state.room,'summary-draft'),'POST',{mode,start:$('#summaryFrom').value,end:$('#summaryTo').value,keys:snapshot?.keys||[]});
      if (!state.active()) return;
      $('#summaryOptions').hidden=true;
      const room=rooms.find(r=>r.id===state.room);
      summaryStatus.textContent=draft.label+' · 저장하면 '+title(room)+' 참여자가 볼 수 있습니다.';
      const editor=(label,value,tag,max)=>{
        const wrap=make('label'), field=make(tag);
        wrap.style.display='block'; field.style.width='100%'; field.maxLength=max;
        wrap.append(label,field); field.value=value; summaryBody.append(wrap); return field;
      };
      const titleField=editor('제목',draft.title,'input',120);
      const fields=draft.items.map(item=>editor(item.group,item.text,'textarea',1500));
      const save=make('button'); save.textContent='이 대화방에 저장'; summaryBody.append(save);
      save.onclick=async ()=>{
        save.disabled=true;
        try {
          await api(summaryUrl(state.room,'summaries'),'POST',{id:draft.id,title:titleField.value,texts:fields.map(f=>f.value)});
          if(state.active()){summaryBody.replaceChildren();summaryStatus.textContent='이 대화방의 요약 기록에 저장했습니다.'}
        } catch(e){if(state.active()){summaryStatus.textContent=e.message;save.disabled=false}}
      };
    } catch(e){if(state.active()){summaryStatus.textContent=e.message;button.disabled=false}}
  };
};
$('#summaryHistory').onclick=async ()=>{
  const state=summaryOpen(true);
  summaryStatus.textContent='기록을 불러오는 중입니다…';
  try {
    const data=await api(summaryUrl(state.room,'summaries'));
    if(!state.active())return;
    summaryStatus.textContent=data.items.length?'':'아직 저장된 요약이 없습니다.';
    for(const row of data.items){
      const box=make('details'), header=make('summary'), meta=make('p');
      header.textContent=row.title;
      meta.textContent=[row.label,row.author,new Date(row.saved_at.replace(' ','T')+'Z').toLocaleString('ko-KR')].join(' · ');
      box.append(header,meta);
      for(const item of row.items){
        const line=make('p');line.textContent=item.group+' · '+item.text;
        item.sources.forEach((src,i)=>{
          const link=make('button');link.type='button';link.textContent='원문 보기 '+(i+1);
          link.onclick=()=>{summaryDialog.close();selectRoom(state.room,src.parent??src.id);if(src.parent)openThread(state.room,src.parent,src.id)};
          line.append(' ',link);
        });
        box.append(line);
      }
      summaryBody.append(box);
    }
  }catch(e){if(state.active())summaryStatus.textContent=e.message}
};
