// Test-only transport for the official SDK. Every request stays in this process.
globalThis.fetch = async (url, init) => {
  if (String(url) !== 'https://api.openai.com/v1/responses') throw Error('Unexpected endpoint');
  const { model,input,instructions,text,store,tools } = JSON.parse(init.body);
  if (tools?.[0]?.type==='web_search' && store===false && Array.isArray(input)) {
    return Response.json({model,status:'completed',output:[{type:'web_search_call',status:'completed'},
      {type:'message',role:'assistant',content:[{type:'output_text',text:'Source',annotations:[
        {type:'url_citation',url:'https://example.org/',title:'Example',start_index:0,end_index:6}]}]}]});
  }
  if (store !== false || !instructions.includes('untrusted') || !text.format.strict) throw Error('Unexpected request');
  const rows = JSON.parse(input);
  const reply = text.format.name === 'translation'
    ? { items:rows.map(r=>({ref:r.ref, text:'Translated '+r.text})) }
    : { highlights:[{text:'Meeting summary',message_ids:rows.map(r=>r.id).slice(-3)}],decisions:[],actions:[],open_questions:[] };
  if (rows.some(r=>r.text === 'bad-response')) reply.items = [];
  return Response.json({id:'test-response',object:'response',model,status:'completed',output:[
    {type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(reply),annotations:[]}]}]});
};
