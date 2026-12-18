// 취소 대상 선택과 결재문서 표시. 실제 상태 전이는 기존 결재 절차를 사용한다.
const attendanceCancel = (() => {
  const head = names => names.map(n=>`<th>${n}</th>`).join('')
  const cells = values => values.map(v=>`<td>${E(v)}</td>`).join('')
  const available = d => {
    if (!attendance.canRequest(d)) return []
    const booked = attendance.links(d)
    return attendance.entries(d).filter(e=>!booked.has(e.key))
  }

  function select(id,back,index=0,existing=null) {
    const source = get(id), rows = available(source)
    if (!rows.length) return alert('취소할 수 있는 근태일자가 없습니다.')
    const groups = new Map()
    for (const row of rows) {
      if (!groups.has(row.index)) groups.set(row.index,[])
      groups.get(row.index).push(row)
    }
    if (!groups.has(index)) index=rows[0].index
    const chosen = new Set(rows.filter(r=>existing?.cancellation.keys.includes(r.key)).map(r=>r.key))
    let mode = chosen.size ? 'day' : null
    popup(`<div class="attPanel attSelect">
      <h2>근태신청취소</h2>
      <table class="attSource"><tr><th>신청일</th><td>${E(source.created.slice(0,10))}</td>
        <th>신청자</th><td>${E(users[source.owner])}</td></tr>
        <tr><th>문서번호</th><td colspan="3">${num(source)}</td></tr>
        <tr><th>제목</th><td colspan="3">${E(source.title)}</td></tr></table>
      <p class="sub">신청 항목 전체 또는 개별 근태일자를 선택하세요. 체크를 모두 풀면 선택 방식을 바꿀 수 있습니다.</p>
      <div id="attPlans" class="scroll"></div>
      <div id="attDays" class="scroll"></div>
      <details><summary id="attCount" aria-live="polite"></summary><div class="scroll" id="attSelected"></div></details>
      ${source.kind===WORKDAY?'<p class="attGuide">휴일근무와 연결된 대체휴무 또는 대체휴가가 함께 취소됩니다.</p>':''}
      <footer><button id="attBack">취소</button><button id="attProceed" class="primary">신청취소</button></footer>
    </div>`)
    const checkbox = (type,value,label,set) => {
      const count = set.filter(r=>chosen.has(r.key)).length
      const disabled = mode && type!==mode
      return `<input type="checkbox" data-type="${type}" value="${value}" aria-label="${E(label)}"
        ${disabled?'disabled':count===set.length?'checked':count?'data-partial':''}>`
    }
    function days(set,editable) {
      if (!set.length) return '<p class="sub">선택한 일자가 없습니다.</p>'
      return `<table><thead><tr>${editable?`<th>${checkbox('day','all','표시된 근태일자 전체 선택',set)}</th>`:''}
        ${head(['부서','사원','직급','근태일자','시작시간','종료시간','출퇴근적용여부'])}</tr></thead>
        <tbody>${set.map(row=>{
          const [name,position] = row.person.split(' ')
          return `<tr>${editable?`<td>${checkbox('day',row.key,row.date+' 선택',[row])}</td>`:''}
            ${cells([dept[users.indexOf(row.person)],name,position,row.date,row.start||'—',row.end||'—'])}
            <td><span class="attApplied" title="체험판 표시용">적용</span></td></tr>`
        }).join('')}</tbody></table>`
    }
    function draw() {
      $('#attPlans').innerHTML=`<table><thead><tr><th>${checkbox('plan','all','항목 전체 선택',rows)}</th>
        ${head(['근태분류','근태항목','시작일','종료일','일수'])}</tr></thead>
        <tbody>${[...groups].map(([i,set])=>{
          const row=set[0]
          return `<tr data-group="${i}" class="${i===index?'active':''}">
            <td>${checkbox('plan',i,row.item+' 항목 선택',set)}</td><td>${E(row.category)}</td>
            <td><button class="plain" type="button">${E(row.item)}</button></td>
            ${cells([row.from,row.to,row.item.includes('반차')?0.5:set.length])}</tr>`
        }).join('')}</tbody></table>`
      $('#attDays').innerHTML=days(groups.get(index),true)
      $('#attCount').textContent=`선택일 (${chosen.size})`
      $('#attSelected').innerHTML=days(rows.filter(r=>chosen.has(r.key)),false)
      $('#attProceed').disabled=!chosen.size
      all('.attSelect [data-partial]').forEach(el=>el.indeterminate=true)
    }
    $('#attPlans').onclick=event=>{
      const tr=event.target.closest('[data-group]')
      if (tr && !event.target.matches('input')) {index=Number(tr.dataset.group);draw()}
    }
    $('.attSelect').onchange=event=>{
      const el=event.target, type=el.dataset.type
      if (!type || mode && type!==mode) return
      const allRows=el.value==='all'
      if (type==='plan' && !allRows) index=Number(el.value)
      const affected = type==='plan' ? (allRows?rows:groups.get(index)) :
        groups.get(index).filter(r=>allRows || r.key===el.value)
      for (const r of affected) el.checked ? chosen.add(r.key) : chosen.delete(r.key)
      mode=chosen.size?type:null
      draw()
    }
    $('#attBack').onclick=back
    $('#attProceed').onclick=()=>{
      if (!chosen.size) return
      const request=attendance.request(source,chosen,existing)
      edit(request.kind,request.id,false,request)
    }
    draw()
  }

  function summary(d) {
    const c = d.cancellation, source = c?get(c.source):d
    if (!attendance.isOriginal(source)) return ''
    const links = attendance.links(source)
    if (!c && !links.size) return ''
    const rows = attendance.entries(source).filter(r=>c?c.keys.includes(r.key):links.has(r.key))
    const title = c ? '취소 신청내역 · 원문 '+num(source) : '근태 취소내역'
    return `<section class="attSummary"><h3>${title}</h3><div class="scroll"><table>
      <thead><tr>${head(['근태항목','대상자','근태일자','시간',c?'대체휴무일':'취소 상태'])}</tr></thead>
      <tbody>${rows.map(r=>`<tr>${cells([r.item,r.person,r.date,attendance.time(r),
        c?r.alternate||'—':attendance.label(source,links.get(r.key))])}</tr>`).join('')}</tbody></table></div></section>`
  }

  function start(d) {
    const sheet = $('#app .sheet')
    sheet.querySelector('h2').textContent=attendance.caption(d)
    sheet.querySelectorAll(':scope > .fields, .tool, .editmenu, #body, #duration').forEach(el=>el.style.display='none')
    sheet.querySelectorAll('h3').forEach(el=>{if(el.textContent==='본문 *')el.hidden=true})
    sheet.querySelector('.meta').insertAdjacentHTML('afterend',summary(d)+
      '<p class="attGuide">원문의 결재선을 적용했습니다. 취소 문서가 최종 승인되면 선택한 일정만 취소됩니다.</p>')
    $('#memo').parentElement.firstChild.textContent='취소 사유 *'
    $('#memo').placeholder='취소 사유를 입력하세요.'
    $('#memo').required=true
  }
  return {available,select,summary,start}
})()
