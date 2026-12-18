const attendanceCalendar = (() => {
  const dayNames = [...'일월화수목금토']
  const colors = {1:'outside',18:'outside',19:'extra',24:'change',25:'change',[WORKDAY]:'change'}
  const slot = (y,m) => String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')
  function monthDays(month) {
    const first = month+'-01', start = new Date(first).getUTCDay()
    const [year,m] = month.split('-').map(Number)
    const last = new Date(Date.UTC(year,m,0)).getUTCDate()
    return Array.from({length:Math.ceil((start+last)/7)*7},(_,i)=>attendance.shift(first,i-start))
  }
  function open(scope='기본',kind=null) {
    let month = today().slice(0,7), wide = false, list = false
    let expanded = !!db.calendarRows?.[me]
    const inScope = () => attendance.events(scope,kind)
    if (kind!=null) {
      const mine = inScope().filter(e=>attendance.canRequest(e.source) && !e.linked)
      if (mine.length && !mine.some(e=>e.date.startsWith(month))) month=mine.at(-1).date.slice(0,7)
    }
    function move(offset) {
      const [year,m] = month.split('-').map(Number)
      const target = new Date(Date.UTC(year,m-1+offset,1))
      month = slot(target.getUTCFullYear(),target.getUTCMonth()+1)
      draw()
    }
    function chip(e,i) {
      const actor = e.linked && match(e.linked,0) ? e.linked : e.linked ? null : e.source
      const approver = !actor ? null : actor.state==='종결' ? actor.line.at(-1) : current(actor)
      const size = e.item.includes('반차')?'0.5':'1'
      const title = (scope==='기본'?'':e.person+' · ')+e.item+' ('+size+') '+e.status+
        (users[approver]?'('+users[approver].split(' ')[0]+')':'')
      const color = e.linked ? (e.status==='취소완료'?'cancelled':'pending') : colors[e.source.kind] || 'vacation'
      return `<button type="button" data-event="${i}" class="calChip ${color}" title="${E(title)}" aria-label="${E(e.date+' '+title)}">${E(title)}</button>`
    }
    function draw() {
      const rows = inScope().filter(e=>list || e.date.startsWith(month))
      const nowDate=today()
      const buckets = new Map()
      rows.forEach((event,i)=>{
        if (!buckets.has(event.date)) buckets.set(event.date,[])
        buckets.get(event.date).push(i)
      })
      const cells = list ? '': monthDays(month).map((date,i)=>{
        const outside = !date.startsWith(month)
        const items = buckets.get(date) || []
        const visible = expanded ? items : items.slice(0,3)
        const holiday = {'01-01':'신정','12-25':'성탄절'}[date.slice(5)]
        return `<div class="calDay ${outside?'faint':''} ${date===nowDate?'today':''}">
          <time datetime="${date}" class="w${i%7}">${Number(date.slice(8))}일</time>
          ${!outside && holiday ? `<span class="calHoliday">${holiday}</span>` : ''}
          ${visible.map(n=>chip(rows[n],n)).join('')}
          ${visible.length<items.length?`<button type="button" class="calMore">+ ${items.length-visible.length}건 더보기</button>`:''}</div>`
      }).join('')
      const table = !list ? '' : `<div class="scroll"><table><thead><tr><th>일자</th><th>대상자</th><th>근태항목</th><th>시간</th><th>결재상태</th></tr></thead><tbody>
        ${rows.map((e,i)=>`<tr><td>${E(e.date)}</td><td>${E(e.person)}</td><td>${chip(e,i)}</td><td>${E(attendance.time(e))}</td><td>${e.status}</td></tr>`).join('') || '<tr><td colspan="5">표시할 일정이 없습니다.</td></tr>'}</tbody></table></div>`
      popup(`<div class="attPanel attCalendar ${wide?'full':''}">
        <header><h2>근태일정</h2><div class="row"><button id="attView">${list?'달력':'목록'}</button>
        <button id="attExpand">${wide?'축소':'확대'}</button><button id="attHelp">도움말</button></div></header>
        <p class="attGuide" id="attInfo" hidden>결재완료된 본인 신청을 선택한 뒤 결재취소를 누르세요. 신청 항목 전체 또는 개별 근태일을 선택해 취소 문서를 상신합니다. 원래 일정은 최종 승인 후에만 취소됩니다.</p>
        ${kind!=null?`<p class="attGuide">${E(forms[kind].name)} 취소는 캘린더에서 원문을 선택하세요. <button id="attReset">전체 양식 보기</button></p>`:''}
        <header class="attBar">${list?'<strong>전체 기간</strong>':`<div class="row"><strong>${month.slice(0,4)}년 ${Number(month.slice(5))}월</strong>
          <button id="attPrev" aria-label="이전 달">‹</button><button id="attNext" aria-label="다음 달">›</button><button id="attNow">이번달</button></div>`}
          <div class="row">${['기본','부서','대리신청'].map(s=>`<button data-scope="${s}" aria-pressed="${s===scope}">${s}</button>`).join('')}
          <button id="attRows" ${list?'hidden':''} aria-pressed="${expanded}" title="일자별 신청내역 모두 보기">${expanded?'접어 보기':'모두 보기'}</button></div>
        </header>
        ${list?table:`<div class="attScroll"><div class="calGrid">${dayNames.map((n,i)=>`<b class="w${i}">${n}</b>`).join('')}${cells}</div></div>`}
        <p class="sub">${scope==='기본'?'내 근태일정':scope==='부서'?'열람 가능한 소속 부서 일정':'내가 다른 직원 대신 신청한 일정'} · ${rows.length}건　일정을 누르면 상세내역을 확인할 수 있습니다.</p>
      </div>`)
      if (!list) {
        $('#attPrev').onclick=()=>move(-1)
        $('#attNext').onclick=()=>move(1)
        $('#attNow').onclick=()=>{month=today().slice(0,7);draw()}
      }
      $('#attView').onclick=()=>{list=!list;draw()}
      $('#attExpand').onclick=()=>{wide=!wide;draw()}
      $('#attHelp').onclick=()=>{$('#attInfo').hidden=!$('#attInfo').hidden}
      if ($('#attReset')) $('#attReset').onclick=()=>{kind=null;draw()}
      function toggle() {
        if (commit(s=>{(s.calendarRows??={})[me]=!expanded})) {expanded=!expanded;draw()}
      }
      $('#attRows').onclick=toggle
      all('dialog .calMore').forEach(b=>b.onclick=toggle)
      all('dialog [data-scope]').forEach(b=>b.onclick=()=>{scope=b.dataset.scope;draw()})
      all('dialog [data-event]').forEach(b=>b.onclick=()=>inspect(rows[+b.dataset.event]))
    }
    function inspect(e) {
      const d=e.source, own=attendance.canRequest(d)
      const can=own && !e.linked
      const info = [['대상자',e.person],['구분',e.item],['일시',e.date+' · '+attendance.time(e)],...(e.alternate ? [['연결 일정',e.paired?e.from+' 휴일근무':e.alternate+' 대체휴무']]:[]),['사유',e.reason||'—'],['상태',e.status]]
      popup(`<div class="attPanel attDetail"><h2>${E(forms[d.kind].name)}</h2>
        <table><tr><th>제목</th><td>${btn(E(d.title),`detail(${d.id})`,'plain')}</td></tr>${info.map(([name,value])=>`<tr><th>${name}</th><td>${E(value)}</td></tr>`).join('')}</table>
        ${can?`<div class="attGuide"><b>결재취소 참고사항</b><p>원문의 결재선이 자동으로 반영됩니다. 지난 근태일자는 원문과 최종결재자가 같아야 합니다.</p></div>`:''}
        ${e.paired?'<p>대체휴무와 연결된 휴일근무도 함께 취소됩니다.</p>':''}
        <footer><button id="attBack">근태일정</button>${btn('원문 보기',`detail(${d.id})`)}
        ${e.linked&&match(e.linked,0)?btn('취소문서 보기',`detail(${e.linked.id})`):''}
        ${can?'<button class="primary" id="attCancel">결재취소</button>':''}</footer></div>`)
      $('#attBack').onclick=draw
      if (can) $('#attCancel').onclick=()=>attendanceCancel.select(d.id,()=>inspect(e),e.index)
    }
    draw()
  }
  return {open,monthDays}
})()
