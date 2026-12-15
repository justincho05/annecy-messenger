import test from 'node:test';
import assert from 'node:assert/strict';
import {summaryStatements,koreanMeetingFact} from '../summary_facts.mjs';
test('one message can confirm a choice and leave a separate question unresolved',()=>{
  const rows=summaryStatements([{author:'A',body:'I recommend option C.'},{author:'B',body:'C안으로 확정할게요. 금액은 미정입니다.'}]);
  assert.deepEqual(rows.map(r=>[r.source,r.category]),[['1','highlights'],['2','decisions'],['2','open_questions']]);
});
test('strict French and inclusive English deadlines retain owner and time',()=>{
  const rows=summaryStatements([{author:'유진',body:'Je vérifierai la version française jeudi avant 17 h.'},{author:'Alex',body:'I will send the final banner files to Seoyeon by Friday at noon.'}]);
  assert.deepEqual(rows.map(r=>r.deadline),['목요일 17시 전','금요일 정오까지']);
  assert.deepEqual(rows.map(r=>koreanMeetingFact(r,['서연','Alex','유진'])),['유진 · 목요일 17시 전 · 프랑스어 버전 검토','Alex가 금요일 정오까지 서연에게 최종 배너 파일 전달']);
});
