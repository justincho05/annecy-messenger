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
