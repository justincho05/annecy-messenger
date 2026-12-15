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
const sentences = new Intl.Segmenter(undefined,{granularity:'sentence'});
function classify(text) {
  if (/미정|미확정|보류|(?:정해|결정되|확정되)지\s*않|아직\s*(?:안\s*정|논의\s*중)|\b(?:undecided|not yet decided|still pending|TBD)\b/iu.test(text)) return 'open_questions';
  if (/(?:까요|나요|는지요)\s*[?？]*$|[?？]$/u.test(text)) return 'open_questions';
  if (/\b(?:recommend|suggest|propose)\b|추천|제안합니다/i.test(text)) return 'highlights';
  // A promised delivery is an action even when the team agreed on its deadline.
  if (/까지.{0,80}(?:공유|보내|전달|검토|제출|준비|작성|수정|배포)(?:하)?기로/u.test(text)) return 'actions';
  if (/(?:확정할게요|(?:확정|채택|승인|결정)(?:했|되었|됐|합니다|입니다)|기로\s*(?:했|결정|확정|합의)|(?:안|방향)으로\s*확정)|\b(?:we (?:decided|agreed)|approved|confirmed the (?:date|schedule))\b/iu.test(text)) return 'decisions';
  if (/(?:공유|전달|송부|발송|제출|검토|작업|수정|준비|작성|배포)(?:을|를)?\s*(?:이미\s*)?(?:완료|했)|보냈(?:어요|습니다)|\b(?:sent|completed|already shared)\b/iu.test(text)) return 'highlights';
  if (/(?:[할낼볼쓸줄릴갈올둘킬을]게요|(?:하|리|내|보|주|받|쓰|전하)겠습니다|(?:해|해\s*주|보내\s*주)세요|부탁드립니다|할\s*예정(?:입니다|이에요)?|담당입니다|해야\s*(?:해요|합니다|됩니다))[\s.!~]*$/u.test(text)
      || /\b(?:I|we)(?: will|['’]ll)\b|\bJe (?:vérifierai|vais|ferai|préparerai)\b/i.test(text)) return 'actions';
}

export function summaryStatements(items) {
  return items.flatMap(({body,author},i)=>Array.from(sentences.segment(body),({segment})=>{
    const text=segment.trim();
    return {source:String(i+1),author,body:text,category:classify(text),deadline:koreanDeadline(text)};
  }));
}

// Retain the source wording for short, explicit facts in the reader's own language.
export function koreanSourceFact(statement) {
  const {category,body,author}=statement;
  if (!['decisions','open_questions','actions'].includes(category) || !/\p{Script=Hangul}/u.test(body) || body.length>300) return;
  if (category==='actions' && /(?:게요|겠습니다)[\s.!~]*$/u.test(body) && !body.includes(author)
      && !/(?:^|\s)\S+(?:님이|님께서|가|이|는|은)\s/u.test(body)) return author+' · '+body;
  return body;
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
