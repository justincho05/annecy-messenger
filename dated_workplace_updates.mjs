// Match whole updates before splitting out names. Particles and prepositions
// determine whether the named employee sent the document or received it.
const clock = '((?:[01]?\\d|2[0-3]):[0-5]\\d)';
const date = '(1[0-2]|0?[1-9])월 ([12]\\d|3[01]|0?[1-9])일 ';
const postponed = new RegExp('^회의가 '+date+clock+'에서 '+date+clock+'(?:으로|로) 연기됐어요[.]?$','u');
const japaneseSend = new RegExp('^'+clock+'に(.+?)に(議事録|予算表|資料)を送りました。?$','u');
const chineseReceipt = new RegExp('^我在'+clock+'收到了(.+?)发来的(预算表|会议纪要|资料)。?$','u');
const englishEmail = new RegExp('^I emailed the (revised agenda|budget spreadsheet|meeting minutes) to (.+?) at '+clock+'[.]?$','u');
const months = 'January February March April May June July August September October November December'.split(' ');
const docs = {
  minutes:['회의록','議事録','会议纪要','meeting minutes'],
  budget:['예산표','予算表','预算表','budget spreadsheet'],
  files:['자료','資料','资料','materials'],
  agenda:['수정된 안건 목록','修正版の議題一覧','修订后的议程','revised agenda']
};
const langs = ['ko','ja','zh-CN','en'];
export function datedWorkplaceUpdate(body,target,names=[]) {
  const lang=langs.indexOf(target);
  if (lang<0) return;
  const moved=postponed.exec(body);
  if (moved) {
    const [,m,d,t,n,e,u]=moved;
    return [body,`会議は${+m}月${+d}日${t}から${+n}月${+e}日${u}に延期されました。`,
      `会议从${+m}月${+d}日${t}推迟到了${+n}月${+e}日${u}。`,
      `The meeting was postponed from ${months[m-1]} ${+d} at ${t} to ${months[n-1]} ${+e} at ${u}.`][lang];
  }
  const send=japaneseSend.exec(body), receive=chineseReceipt.exec(body), email=englishEmail.exec(body);
  const match=send ?? receive ?? email;
  if (!match) return;
  const [,first,person,last]=match;
  if (!names.includes(person)) return;
  const time=email?last:first;
  const sourceDoc=email?first:last;
  const sourceIndex=email?3:send?1:2;
  if (lang===sourceIndex) return body;
  const doc=Object.values(docs).find(row=>row[sourceIndex]===sourceDoc)[lang];
  const object=doc+(doc.endsWith('록')?'을':'를');
  if (receive) return [`${time}에 ${person} 님이 보낸 ${object} 받았어요.`,
    `${time}に${person}さんから${doc}を受け取りました。`,body,`At ${time}, I received the ${doc} from ${person}.`][lang];
  return [`${time}에 ${person} 님에게 ${object} ${email?'이메일로 ':''}보냈어요.`,
    `${time}に${person}さんに${doc}を${email?'メールで':''}送りました。`,
    `我在${time}${email?'通过电子邮件':''}把${doc}发给了${person}。`,
    `I sent the ${doc} to ${person} at ${time}.`][lang];
}
