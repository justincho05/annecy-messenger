// Preserve explicit 24-hour times when translating common branch-office updates.
const translations = {
  ko: {
    move: (from,to) => `내일 회의를 ${from}에서 ${to}으로 옮겼어요`,
    send: (what,time) => `${time}에 ${what === 'report' ? '보고서를' : '자료를'} 보낼게요`,
    received: '자료를 받았어요'
  },
  pl: {
    move: (from,to) => `Jutrzejsze spotkanie zostało przeniesione z ${from} na ${to}`,
    send: (what,time) => `Wyślę ${what === 'report' ? 'raport' : 'materiały'} o ${time}`,
    received: 'Otrzymałam materiały'
  },
  ru: {
    move: (from,to) => `Завтрашнюю встречу перенесли с ${from} на ${to}`,
    send: (what,time) => `Я отправлю ${what === 'report' ? 'отчёт' : 'материалы'} в ${time}`,
    received: 'Я получила материалы'
  },
  vi: {
    move: (from,to) => `Cuộc họp ngày mai đã được chuyển từ ${from} sang ${to}`,
    send: (what,time) => `Tôi sẽ gửi ${what === 'report' ? 'báo cáo' : 'tài liệu'} lúc ${time}`,
    received: 'Tôi đã nhận được tài liệu'
  }
};
const clock = '(?:[01]?\\d|2[0-3]):[0-5]\\d';
const moved = new RegExp('^내일 회의를 ('+clock+')에서 ('+clock+')(?:으로|로) (?:옮겼어요|변경했어요)([.!]?)$','u');
const polish = new RegExp('^Wyślę (materiały|raport) o ('+clock+')([.!]?)$','iu');
const vietnamese = new RegExp('^Tôi sẽ gửi (báo cáo|tài liệu) lúc ('+clock+')([.!]?)$','iu');
export function officeUpdate(body,target) {
  const output=translations[target];
  if (!output) return;
  const move=moved.exec(body);
  if (move) return target==='ko' ? body : output.move(move[1],move[2])+move[3];
  const pl=polish.exec(body), vi=vietnamese.exec(body);
  const send=pl ?? vi;
  if (send) {
    if (target===(pl?'pl':'vi')) return body;
    const what=/^(raport|báo cáo)$/iu.test(send[1])?'report':'materials';
    return output.send(what,send[2])+send[3];
  }
  const received=/^Я получила материалы([.!]?)$/iu.exec(body);
  if (received) return target==='ru'?body:output.received+received[1];
}
