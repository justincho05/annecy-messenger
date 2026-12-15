import test from 'node:test';
import assert from 'node:assert/strict';
import {summaryStatements,koreanMeetingFact,koreanSourceFact} from '../summary_facts.mjs';
test('Korean decision, assigned work and undecided terms retain separate sources and the deadline',()=>{
  const rows=summaryStatements([
    {author:'지현',body:'배너는 A안으로 진행하기로 했어요'},
    {author:'민수',body:'민수가 금요일 15시까지 시안을 공유할게요'},
    {author:'지현',body:'할인율은 아직 미정이에요'}
  ]);
  assert.deepEqual(rows.map(r=>[r.source,r.category]),[['1','decisions'],['2','actions'],['3','open_questions']]);
  assert.equal(koreanSourceFact(rows[1]),'민수가 금요일 15시까지 시안을 공유할게요');
});
test('completed work, future tasks, proposals and questions do not become decisions',()=>{
  const rows=summaryStatements([{author:'유진',body:'수정본을 보냈습니다. 내일까지 전달하겠습니다. B안을 추천합니다. 이대로 결정할까요?'}]);
  assert.deepEqual(rows.map(r=>r.category),['highlights','actions','highlights','open_questions']);
  assert.equal(koreanSourceFact(rows[1]),'유진 · 내일까지 전달하겠습니다.');
  assert.ok(rows.every(r=>r.source==='1'));
});
test('one message can confirm a choice and leave a separate question unresolved',()=>{
  const rows=summaryStatements([{author:'A',body:'I recommend option C.'},{author:'B',body:'C안으로 확정할게요. 금액은 미정입니다.'}]);
  assert.deepEqual(rows.map(r=>[r.source,r.category]),[['1','highlights'],['2','decisions'],['2','open_questions']]);
});
test('strict French and inclusive English deadlines retain owner and time',()=>{
  const rows=summaryStatements([{author:'유진',body:'Je vérifierai la version française jeudi avant 17 h.'},{author:'Alex',body:'I will send the final banner files to Seoyeon by Friday at noon.'}]);
  assert.deepEqual(rows.map(r=>r.deadline),['목요일 17시 전','금요일 정오까지']);
  assert.deepEqual(rows.map(r=>koreanMeetingFact(r,['서연','Alex','유진'])),['유진 · 목요일 17시 전 · 프랑스어 버전 검토','Alex가 금요일 정오까지 서연에게 최종 배너 파일 전달']);
});
