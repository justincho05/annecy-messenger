import test from 'node:test';
import assert from 'node:assert/strict';
import {isTargetLanguage} from '../message_language.mjs';

test('recognizes matching languages without translating mixed or foreign messages as Korean',()=>{
  for (const [target,body] of [
    ['ko','배너는 A안으로 진행하기로 했어요'],['ko','민수가 금요일 15시까지 시안을 공유할게요'],
    ['ko','@Alex 확인 부탁드려요!\nhttps://example.com/a'],['ko','할인율은 아직 미정이에요'],
    ['en','Hello!'],['en','I will send it tomorrow.'],['vi','Tôi sẽ gửi tài liệu lúc 17:40.'],
    ['fr','Bonjour tout le monde !'],['ru','Завтра я отправлю документы.'],['pl','Wyślę raport o 08:05.'],
    ['ja','明日、資料を送ります。'],['zh-CN','我明天会把文件发给你。']
  ]) {
    assert.ok(isTargetLanguage(body,target),target);
    assert.ok(!isTargetLanguage(body,target==='ko'?'en':'ko'),target);
  }
  assert.ok(!isTargetLanguage('Hello 민수','ko'));
  assert.ok(isTargetLanguage('Hello 민수','en',['민수']));
  assert.ok(isTargetLanguage('민수 will share the draft by Friday.','en',['민수']));
  assert.ok(!isTargetLanguage('민수가 금요일 15시까지 시안을 공유할게요','en',['민수']));
  assert.ok(!isTargetLanguage('민수 please send this by Friday','ko'));
  assert.ok(!isTargetLanguage('Bonjour tout le monde !','en'));
  assert.ok(isTargetLanguage('👍 15:00 https://example.com','ko'));
});
