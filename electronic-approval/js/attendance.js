// 신청 항목 번호와 근무일을 함께 사용해 같은 날의 서로 다른 신청을 구분한다.
// 취소 상태는 연결된 결재문서로부터 계산한다. 원문과 근태 행은 변경하지 않는다.
const attendance = (() => {
  const sources = {26:25, 32:30, 33:WORKDAY}
  const originals = Object.fromEntries(Object.entries(sources).map(([k,v])=>[v,Number(k)]))
  const isOriginal = d => !!d && !!HR[d.kind] && !d.cancellation
  const caption = d => d.cancellation ? forms[d.cancellation.kind].name+'(상신취소)' : forms[d.kind].name
  const iso = d => d.toISOString().slice(0,10)
  const shift = (date,n) => iso(new Date(Date.parse(date)+n*86400000))

  function entries(d) {
    if (!isOriginal(d)) return []
    const plans = d.erp?.plans?.length ? d.erp.plans : [d.erp?.data || {}]
    return plans.flatMap((v,index)=>{
      const from = v.휴일근무일 || v.시작일 || d.start
      const to = v.휴일근무일 || v.종료일 || d.end || from
      const count = (Date.parse(to)-Date.parse(from))/86400000+1
      if (!Number.isInteger(count) || count<1 || count>366) return []
      const person = v.대상자 || v.야근자 || users[d.owner]
      const category = forms[d.kind].name.replace('신청서','')
      const item = d.kind===WORKDAY ? '근무일대체' : v[HR[d.kind][0]] || (d.kind===2 && d.fields?.[0]) || category
      return Array.from({length:count},(_,i)=>{
        const date = shift(from,i)
        return {key:index+'@'+date, index, date, from, to, person, category, item,
          start:v.시작 || d.from || '', end:v.종료 || d.to || '',
          reason:v.사유 || v['비고(사유)'] || v.업무내용 || d.memo || '',
          alternate:v.대체방식===workday.credit ? '' : v.대체휴무일 || '', altStart:v.대체시작, altEnd:v.대체종료}
      })
    })
  }

  function links(source, omit) {
    const result = new Map()
    for (const doc of db.docs) {
      const c = doc.cancellation
      if (!c || doc.id===omit || c.source!==source.id || c.round!==source.round ||
          !['진행','종결'].includes(doc.state)) continue
      for (const key of c.keys) result.set(key,doc)
    }
    return result
  }
  const canRequest = d => isOriginal(d) && d.owner===me && d.state==='종결' && !!d.line.length
  const label = (source,linked) => linked ? (linked.state==='종결'?'취소완료':'취소진행') :
    (source.state==='종결'?'결재완료':'결재진행')

  function events(scope, kind) {
    const list = []
    for (const source of db.docs) {
      if (!isOriginal(source) || !['종결','진행'].includes(source.state) || !match(source,0)) continue
      if (kind!=null && source.kind!==kind) continue
      const joined = links(source)
      for (const row of entries(source)) {
        const target = users.indexOf(row.person)
        if (scope==='기본' && target!==me) continue
        if (scope==='부서' && dept[target]!==dept[me]) continue
        if (scope==='대리신청' && (source.owner!==me || target===me)) continue
        const linked = joined.get(row.key)
        const event = {...row,source,linked,status:label(source,linked)}
        list.push(event)
        if (row.alternate) list.push({...event,date:row.alternate,item:'대체휴무',
          start:row.altStart||'',end:row.altEnd||'',paired:true})
      }
    }
    return list.sort((a,b)=>a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
  }

  function request(source,keys,existing) {
    const d = existing ? structuredClone(existing) : blank(originals[source.kind] ?? source.kind)
    if (!existing) {
      d.title = ('[상신취소] '+source.title).slice(0,140)
      d.line = [...source.line]
      d.agree = [...source.agree]
      d.refs = [source.id]
      d.folder = source.folder
    }
    d.cancellation = {source:source.id,round:source.round,kind:source.kind,keys:[...keys]}
    return d
  }

  function check(doc, approving=false) {
    const c = doc.cancellation
    if (!c) return
    const source = get(c.source)
    if (!isOriginal(source) || source.kind!==c.kind || source.state!=='종결' || source.round!==c.round ||
        source.owner!==doc.owner || (!approving && doc.owner!==me)) return '취소 가능한 본인의 결재완료 원문을 확인하세요.'
    const reserved = links(source,doc.id)
    const cutoff = approving ? doc.created.slice(0,10) : today()
    const rows = entries(source).filter(e=>c.keys.includes(e.key))
    if (!rows.length || rows.length!==c.keys.length) return '원문에서 취소할 일정을 선택하세요.'
    if (rows.some(e=>reserved.has(e.key))) return '이미 취소되었거나 취소 결재 중인 일정이 있습니다.'
    if (!doc.memo.trim()) return '취소 사유를 입력하세요.'
    if (!doc.line.length || doc.line.includes(doc.owner)) return '결재선을 확인하세요.'
    if (rows.some(e=>e.date<cutoff || (e.alternate && e.alternate<cutoff)) && doc.line.at(-1)!==source.line.at(-1))
      return '과거 근태일자의 최종결재자는 원문과 같아야 합니다.'
  }
  function time(row) {
    return row.start && row.end ? row.start+' ~ '+row.end : '종일'
  }
  return {sources, isOriginal, caption, shift, entries, links, canRequest, label, events, request, check, time}
})()
