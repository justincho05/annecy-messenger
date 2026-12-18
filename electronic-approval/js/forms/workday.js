// 전자결재 체험판의 근무시간코드도움. 각 구간은 시작, 종료, 인정 시간 순서다.
const workday = (() => {
  const [dayOff,credit] = HR[WORKDAY][1].split('|')
  const night = '22:00 06:00 08:00'
  const weekday = (early, normal, extra, late = night) => [early, normal, extra, late]
  const standard = weekday('06:00 09:00 03:00','09:30 18:30 08:00','18:30 06:00 11:30')
  const ten = weekday('06:00 10:00 04:00','10:00 20:00 08:00','20:00 06:00 10:00')
  const holiday = weekday('','08:00 17:00 08:00','08:00 22:00 12:00','')
  const foreign = weekday('','10:00 18:30 07:30','18:30 06:00 11:30')
  const profiles = [
    {code:'10', name:'표준근무', regular:standard, lunchOnly:true,
      monday:weekday('06:00 14:30 07:30','14:30 18:30 04:00','18:30 06:00 11:30'),
      weekend:weekday('','09:00 18:00 08:00','06:00 06:00 23:00')},
    {code:'1000', name:'수(5시)', regular:weekday('06:00 08:00 02:00','09:30 18:30 07:30','19:00 06:00 11:00'),
      weekend:weekday('','09:30 18:30 07:30','07:00 22:00 13:00',''),
      sunday:weekday('','09:30 18:30 07:30','07:00 22:00 13:00')},
    {code:'2000', name:'10시출근', regular:ten},
    {code:'3000', name:'폴란드', regular:weekday('06:00 08:30 02:30','08:30 16:30 07:00','18:30 06:00 11:30'),
      monday:weekday('06:00 08:00 02:00','08:30 16:30 07:00','18:30 06:00 11:30'),
      weekend:foreign, sunday:weekday('','10:00 18:30 08:30','18:30 06:00 11:30'), lunchOnly:true},
    {code:'4000', name:'베트남', regular:weekday('06:00 08:30 02:30','08:30 17:30 08:00','17:30 06:00 12:30'),
      weekend:foreign, sunday:weekday('','10:00 18:30 08:30','18:30 06:00 11:30'), lunchOnly:true},
    {code:'5000', name:'러시아', regular:weekday('06:00 09:00 03:00','10:00 18:30 07:30','18:30 06:00 11:30'),
      weekend:foreign, sunday:weekday('','10:00 18:30 08:30','18:30 06:00 11:30'), lunchOnly:true},
    {code:'6000', name:'휴일', regular:weekday('06:00 08:00 02:00','08:00 17:00 08:00','17:00 06:00 12:00')},
    {code:'6010', name:'9:30-16:30단축근무', regular:weekday('06:00 09:00 03:00','09:30 16:30 06:00','16:30 06:00 12:30'),
      monday:weekday('06:00 09:30 03:30','09:30 16:30 06:00','16:30 06:00 12:30')},
    {code:'6020', name:'10-17단축근무', regular:weekday('06:00 09:00 03:00','10:00 17:00 06:00','17:00 06:00 12:00')},
    {code:'7010', name:'파견근무', regular:weekday('06:00 09:00 03:00','09:00 18:00 08:00','19:00 06:00 11:00')},
    {code:'7720', name:'간주근로', regular:weekday('06:00 09:00 03:00','09:00 18:00 08:00','19:00 22:00 03:00')},
    {code:'8000', name:'송년회', regular:ten, monday:weekday('','12:30 16:30 04:00','',''), noBreak:true}
  ]
  function periods(p, day) {
    if (day === 1 && p.monday) return p.monday
    if (day === 0 && p.sunday) return p.sunday
    return day === 0 || day === 6 ? p.weekend || holiday : p.regular
  }
  function hours(code, date) {
    const p = profiles.find(x => x.code === code)
    return p && date ? periods(p, new Date(date+'T12:00').getDay())[1].split(' ', 2) : ['09:00','18:00']
  }
  function timetable(p) {
    const headings = ['조기근무','정상근무','연장근무','야간근무']
    const days = Array.from('월화수목금토일', (name,i) => {
      const cells = periods(p, (i+1)%7).map(period => {
        if (!period) return '<td colspan="3"></td>'
        let [start,end,duration] = period.split(' ')
        return `<td>${start}</td><td>${end}</td><td>${duration.replace(':','시간 ')}분</td>`
      })
      return `<tr><td>${i<5?'근무일':'휴일'}</td><td>${name}</td>${cells.join('')}</tr>`
    })
    const breaks = p.noBreak ? [] : [['중식','12:00','13:00']]
    if (!p.noBreak && !p.lunchOnly) breaks.push(['석식','18:00','19:00'])
    return `<div class="scroll"><table><thead><tr><th rowspan="2">근무구분</th><th rowspan="2">요일</th>
      ${headings.map(h=>`<th colspan="3">${h}</th>`).join('')}</tr>
      <tr>${'<th>시작시간</th><th>종료시간</th><th>인정시간</th>'.repeat(4)}</tr></thead>
      <tbody>${days.join('')}</tbody></table></div>
      <table><tr><th>휴게시간구분</th><th>시작시간</th><th>종료시간</th></tr>
      ${breaks.map(row=>`<tr><td>${row.join('</td><td>')}</td></tr>`).join('') || '<tr><td colspan="3">데이터가 존재하지 않습니다.</td></tr>'}</table>`
  }
  function chooseHours() {
    let picked = profiles.find(p => p.code === X('근무시간코드').value) || profiles[0]
    popup(`<div class="workCodes"><h2>근무시간코드도움</h2>
      <div class="row"><label>검색어　<input type="search" id="codeSearch" placeholder="근무시간코드 또는 근무시간"></label>
      <button id="codeFind">검색</button></div>
      <div class="workCodeGrid"><div class="scroll"><table><thead><tr><th>근무시간코드</th><th>근무시간</th></tr></thead>
      <tbody id="workCodes"></tbody></table></div><div id="workHours"></div></div>
      <footer>${btn('취소','modal.close()')}<button id="applyCode" class="primary">확인</button></footer></div>`)
    function draw() {
      const query = $('#codeSearch').value.trim()
      const list = profiles.filter(p => (p.code+' '+p.name).includes(query))
      if (!list.includes(picked)) picked = list[0]
      $('#workCodes').innerHTML = list.map(p=>`<tr><td><button type="button" aria-pressed="${picked===p}">${p.code}</button></td><td>${p.name}</td></tr>`).join('') || '<tr><td colspan="2">검색 결과가 없습니다.</td></tr>'
      $('#applyCode').disabled = !picked
      $('#workHours').innerHTML = picked ? timetable(picked) : ''
      all('#workCodes tr:has(button)').forEach((row,i) => {
        row.onclick = () => {
          picked = list[i]
          all('#workCodes button').forEach((button,j)=>button.setAttribute('aria-pressed',i===j))
          $('#workHours').innerHTML = timetable(picked)
        }
        row.ondblclick = apply
      })
    }
    function apply() {
      if (!picked) return
      modal.close()
      X('근무시간코드').value = picked.code
      X('근무시간코드').dispatchEvent(new Event('input',{bubbles:true}))
    }
    $('#applyCode').onclick = apply
    $('#codeSearch').oninput = $('#codeFind').onclick = draw
    draw()
    $('#codeSearch').focus()
  }

  function form() {
    const time = (key, value, label, fixed=false) =>
      `<input type="time" data-x="${key}" aria-label="${label}" value="${E(workDoc.erp.data[key]??value)}" ${fixed?'readonly':''}>`
    const shift = `<input type="hidden" data-x="근무시간코드" value="${E(workDoc.erp.data.근무시간코드)}">
      <button type="button" id="workCode" aria-label="근무시간코드도움" onclick="workday.chooseHours()"></button>
      ${time('시작','09:00','휴일근무 시작시간',true)} ~ ${time('종료','18:00','휴일근무 종료시간',true)}`
    const replacement = `${time('대체시작','09:00','대체휴무 시작시간')} ~ ${time('대체종료','18:00','대체휴무 종료시간')}`
    const grant = `${inputX('대체휴가','number',1,true)}
      <button type="button" class="workHelp" aria-label="대체휴가 부여 안내" aria-describedby="workHelpText">?</button>
      <span id="workHelpText" role="tooltip">대체휴가는 휴일근무일 다음 날 자동으로 부여됩니다. 결근 또는 이상근태인 경우에는 부여되지 않습니다.<br>체험판에서는 실제 휴가 잔액에 반영되지 않습니다.</span>`
    return `<div class="xgrid">
      ${rowX('신청구분','<span class="workType">근무일대체</span>',true)}
      ${rowX('대상자',inputX('대상자','text',users[me],true,users),true)}
      ${rowX('대체방식',radiosX('대체방식',[dayOff,credit]),true)}
      ${rowX('휴일근무일',inputX('휴일근무일','date','',true))}
      ${rowX('대체휴무일',inputX('대체휴무일','date','',true))}
      ${rowX('대체휴가',grant)}
      ${rowX('시작/종료시간',shift)}
      ${rowX('시작/종료시간',replacement)}
      ${rowX('사유',inputX('사유','text','',true),true)}
      </div><div class="row workActions">${btn('추가신청','addPlan()')}${btn('신청완료','submitDoc(false)','primary')}</div>
      <div id="plans"></div>`
  }
  function setup(wrap, top) {
    top.innerHTML = `<h1>근무변경신청서</h1><div class="row">${btn('문서목록','go(12)')}${btn('미리보기','preview()')}${btn('보관','submitDoc(true)')}${btn('부서 근태일정','workday.schedule(true)')}${btn('새로고침','workday.reload()')}</div>`
    const banner = $('.hrHero')
    banner.classList.add('workdayHero')
    banner.innerHTML = `<span class="avatar">${ic('user',34)}</span><div><h2>${E(users[me])}</h2>주식회사 아네시 ${E(dept[me])}</div>`
    $('.moduleNav h3').textContent = '· 근무변경신청서 양식 선택'
    $('.moduleNav>div').insertAdjacentHTML('afterbegin',btn(ic('user',27)+'　근태일정','workday.schedule(false)'))
    $('#moduleContent .xhead').innerHTML = `<b>· 신청정보</b><div class="row">${btn(ic('grid',13)+' 확대','workday.expand(this)')}${btn('신청취소','go(12)')}</div>`
    wrap.classList.add('workdayArea')
  }
  function reload() {
    edit(WORKDAY,workDoc.id)
  }
  function expand(button) {
    let expanded = $('.workdayArea').classList.toggle('workdayExpanded')
    button.innerHTML = ic('grid',13)+(expanded?' 축소':' 확대')
    button.setAttribute('aria-pressed',expanded)
  }
  function update() {
    const isLeave = $('#special [name="r대체방식"]:checked').value === credit
    showX('대체휴무일',!isLeave)
    showX('대체시작',!isLeave)
    showX('대체휴가',isLeave)
    const code = X('근무시간코드').value
    const profile = profiles.find(x=>x.code===code)
    $('#workCode').textContent = profile?.name || '근무시간코드'
    $('#workCode').title = profile ? profile.code+' · '+profile.name : '근무시간코드도움'
    const [start,end] = hours(code,X('휴일근무일').value)
    X('시작').value = start
    X('종료').value = end
  }
  function error(v) {
    if (!users.includes(v.대상자)) return '대상자를 선택하세요.'
    if (!v.휴일근무일) return '휴일근무일을 선택하세요.'
    if (!profiles.some(p=>p.code===v.근무시간코드)) return '근무시간코드를 선택하세요.'
    if (v.대체방식===dayOff) {
      if (!v.대체휴무일) return '대체휴무일을 선택하세요.'
      if (v.휴일근무일===v.대체휴무일) return '휴일근무일과 다른 날을 대체휴무일로 선택하세요.'
      if (!v.대체시작 || !v.대체종료 || v.대체시작>=v.대체종료) return '대체휴무 종료시간은 시작시간보다 늦어야 합니다.'
    } else if (v.대체방식===credit) {
      if (!Number.isFinite(+v.대체휴가) || +v.대체휴가<=0) return '대체휴가 일수를 0보다 크게 입력하세요.'
    } else return '대체방식을 선택하세요.'
    if (!v.사유?.trim()) return '사유를 입력하세요.'
  }
  function duplicate(a,b) {
    return a.대상자===b.대상자 && a.휴일근무일===b.휴일근무일
  }
  function result(v) {
    return v.대체방식===credit ? (v.대체휴가 ? v.대체휴가+'일' : '—') :
      [v.대체휴무일, v.대체시작+' ~ '+v.대체종료].join(' ')
  }
  function summary(rows, editing=false) {
    const controls = editing ? '<th><input type="checkbox" id="planAll" aria-label="일정 전체 선택" onchange="selectRows(this,\'plan\')"></th><th>편집</th>' : ''
    const body = rows.map((v,i)=>{
      const fields = [v.대상자,v.휴일근무일,v.시작+' ~ '+v.종료,v.대체방식,result(v),v.사유]
      const buttons = editing ? `<td><input type="checkbox" name="plan" aria-label="${i+1}행 선택" value="${i}" onchange="syncRows('plan')"></td><td>${btn('수정',`changePlan(${i})`)}</td>` : ''
      return `<tr>${buttons}${fields.map(s=>`<td>${E(s)}</td>`).join('')}</tr>`
    })
    return `<div class="scroll"><table><thead><tr>${controls}<th>대상자</th><th>휴일근무일</th><th>시작/종료시간</th><th>대체방식</th><th>대체휴무일 / 대체휴가</th><th>사유</th></tr></thead><tbody>${body.join('')}</tbody></table></div>`
  }
  function plans(erp) {
    if (!erp.plans.length) return erp.removed ? '<p>추가신청으로 새 내역을 등록하세요.</p>' : ''
    return `<header class="xhead"><b>· 추가 신청 내역</b>${btn('선택 삭제','removePlan()')}</header>${summary(erp.plans,true)}`
  }
  function print(v, i, pairs) {
    const code = profiles.find(p=>p.code===v.근무시간코드)
    const values = {신청구분:'근무일대체', 대상자:v.대상자, 대체방식:v.대체방식, 휴일근무일:v.휴일근무일,
      근무시간코드:code ? code.code+' · '+code.name : '—', 휴일근무시간:v.시작+' ~ '+v.종료,
      [v.대체방식===credit?'대체휴가':'대체휴무일']:result(v), 사유:v.사유}
    return `<h3>${i+1}. 근무일대체</h3>${pairs(values)}`
  }
  // 열람 가능한 로컬 신청만 표시한다. 회사의 실제 근태내역과 연결되지 않는다.
  function schedule(group) {
    const rows = []
    for (const d of db.docs) {
      if (!HR[d.kind] || !match(d,0) || !['진행','종결'].includes(d.state)) continue
      for (const v of d.erp?.plans?.length ? d.erp.plans : [d.erp?.data || {}]) {
        const person = v.대상자 || v.야근자 || users[d.owner]
        if (group ? dept[users.indexOf(person)] !== dept[me] : person!==users[me]) continue
        const date = v.휴일근무일 || v.시작일 || d.start
        if (date) rows.push([date,person,forms[d.kind].name,d.state])
        if (v.대체휴무일) rows.push([v.대체휴무일,person,'대체휴무',d.state])
      }
    }
    rows.sort(([a],[b])=>a.localeCompare(b))
    popup(`<h2>${group?'부서 ':''}근태일정</h2><p class="sub">체험판에서 열람 가능한 진행·종결 문서 기준입니다.</p>
      <div class="scroll"><table><tr><th>일자</th><th>대상자</th><th>구분</th><th>상태</th></tr>
      ${rows.map(row=>'<tr><td>'+row.map(E).join('</td><td>')+'</td></tr>').join('') || '<tr><td colspan="4">등록된 일정이 없습니다.</td></tr>'}</table></div>`)
  }
  return {dayOff,credit,form,setup,reload,expand,chooseHours,update,hours,error,duplicate,summary,plans,print,schedule}
})()
