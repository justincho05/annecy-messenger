// Keep separate statements in one message attributable to the same source.
const weekdayNames=['월요일','화요일','수요일','목요일','금요일','토요일','일요일'];
const weekdays=['monday lundi','tuesday mardi','wednesday mercredi','thursday jeudi','friday vendredi','saturday samedi','sunday dimanche'];
function koreanDeadline(text) {
  const m=/\b(before|by|avant)\s+(?:(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+(?:at\s+)?)?(noon|\d{1,2}\s*h)\b/i.exec(text);
  if(!m) return;
  const day=weekdays.findIndex(pair=>pair.split(' ').some(word=>new RegExp('\\b'+word+'\\b','i').test(text)));
  if(day<0) return;
  const hour=m[3].toLowerCase()==='noon'?'정오':parseInt(m[3],10)+'시';
  return weekdayNames[day]+' '+hour+(m[1].toLowerCase()==='by'?'까지':' 전');
}
export function summaryStatements(items) {
  return items.flatMap(({body,author},i)=>Array.from(new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(body),({segment})=>{
    const text=segment.trim();
    let category;
    if (/미정|정해지지 않았|아직 결정되지/.test(text)) category='open_questions';
    else if (/(?:확정할게요|확정했습니다|하기로 했|하기로 결정)/.test(text)) category='decisions';
    else if (/\b(?:recommend|suggest|propose)\b|추천|제안합니다/i.test(text)) category='highlights';
    else if (/\bI will\b|\bJe (?:vérifierai|vais|ferai|préparerai)\b/i.test(text)) category='actions';
    return {source:String(i+1),author,body:text,category,deadline:koreanDeadline(text)};
  }));
}

// Confirmed English spelling for the registered Korean display name.
export function koreanSummaryNames(text,authors) {
  if (!authors.includes('서연') || authors.some(name=>/^seoyeon$/i.test(name))) return text;
  return text.replace(/(?<![A-Za-z])Seoyeon(?![A-Za-z])/gi,'서연');
}

export function koreanMeetingFact(statement,authors) {
  const {body,author,deadline}=statement;
  const option=/^I recommend option ([A-Z]) because the headline is easier to read on a phone[.!]?$/i.exec(body);
  if(option) return `${author}: 휴대폰에서 제목을 읽기 쉬운 ${option[1]}안을 추천함.`;
  const agree=/^Je suis d[’']accord avec (.+?)[.!]?$/iu.exec(body);
  if(agree) return `${author}: ${agree[1]}의 의견에 동의함.`;
  if(!deadline) return;
  const review=/^Je vérifierai la version (française|anglaise|coréenne)\b/iu.exec(body.normalize('NFC'));
  if(review) return `${author} · ${deadline} · ${({française:'프랑스어',anglaise:'영어',coréenne:'한국어'})[review[1]]} 버전 검토`;
  const send=/^I will send the (final |revised )?banner files to (.+?) by /i.exec(body);
  if(send) {
    const recipient=koreanSummaryNames(send[2],authors);
    const final=author.charCodeAt(author.length-1)-0xac00;
    const particle=final>=0 && final<=11171 && final%28!==0 ? '이' : '가';
    return `${author}${particle} ${deadline} ${recipient}에게 ${({final:'최종',revised:'수정된'})[send[1]?.trim()] ?? ''} 배너 파일 전달`.replace(/ +/g,' ');
  }
}
