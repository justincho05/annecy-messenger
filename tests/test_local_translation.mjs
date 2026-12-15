import test from 'node:test';
import assert from 'node:assert/strict';
import {translateLocally,closeLocalTranslation} from '../local_translation.mjs';

test('Node worker preserves names, links, mentions, line breaks and greeting punctuation', async () => {
  try {
    const items = [{ref:'1',text:'@Alex 안녕하세요~~\nhttps://example.com'},
      {ref:'2',text:'민수',names:['민수']}];
    const result = await translateLocally('en',items);
    assert.deepEqual(result.items,[{ref:'1',text:'@Alex Hello~~\nhttps://example.com'},{ref:'2',text:'민수'}]);
  } finally { closeLocalTranslation(); }
});

test('French meeting farewell keeps the original punctuation', async () => {
  try {
    const result = await translateLocally('fr',[{ref:'1',text:'내일 회의에서 봐요.'}]);
    assert.equal(result.items[0].text,'On se voit demain à la réunion.');
  } finally { closeLocalTranslation(); }
});

test('workplace commitments retain action, object and time across variants', async () => {
  const times = [
    ['today','오늘','aujourd’hui'], ['tomorrow','내일','demain'],
    ...['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map((day,i) =>
      ['on '+day,'월화수목금토일'[i]+'요일에',['lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche'][i]])
  ];
  const items = [], ko = [], fr = [];
  for (const action of ['send','share']) for (const noun of ['comments','feedback']) {
    for (const [time,korean,french] of times) {
      items.push({ref:String(items.length), text:`I'll ${action} my ${noun} ${time}!`});
      ko.push(korean+' 제 '+(noun==='comments'?'의견을':'피드백을')+' '+(action==='send'?'보낼게요':'공유할게요')+'!');
      fr.push((action==='send'?'Je vous enverrai':'Je partagerai')+' mes commentaires '+french+'!');
    }
  }
  try {
    for (const [language,expected] of [['ko',ko],['fr',fr]]) {
      const result=await translateLocally(language,items);
      assert.deepEqual(result.items.map(i=>i.text),expected);
    }
    const french=[{ref:'a',text:'Merci, je vais les lire.'},{ref:'b',text:'Je vais les vérifier demain!'}];
    assert.deepEqual((await translateLocally('ko',french)).items.map(i=>i.text),['감사합니다. 읽을게요.','내일 확인할게요!']);
  } finally { closeLocalTranslation(); }
});

test('branch-office translations preserve old/new times, document type and completion', async () => {
  const {officeUpdate}=await import('../office_updates.mjs');
  for (const lang of ['ko','pl','ru','vi']) {
    assert.deepEqual(officeUpdate('내일 회의를 09:15에서 16:45로 변경했어요!',lang).match(/\d+:\d+/g),['09:15','16:45']);
  }
  assert.equal(officeUpdate('Wyślę raport o 08:05.','vi'),'Tôi sẽ gửi báo cáo lúc 08:05.');
  assert.equal(officeUpdate('Tôi sẽ gửi tài liệu lúc 17:40.','ru'),'Я отправлю материалы в 17:40.');
  assert.equal(officeUpdate('Я получила материалы!','ko'),'자료를 받았어요!');
  assert.equal(officeUpdate('Wyślę raport o 28:72.','ko'),undefined);
});
