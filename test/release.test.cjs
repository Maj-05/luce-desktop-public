'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtemp,rm,readFile}=require('node:fs/promises');
const path=require('node:path'),os=require('node:os');
const {consumeStream}=require('../src/core/stream.cjs');
const {decodeRegion,captureRegion}=require('../src/core/region.cjs');
const {memoryStore}=require('../src/core/memory.cjs');
function stream(events){
  const bytes=Buffer.from(events.map(e=>'data: '+(typeof e==='string'?e:JSON.stringify(e))+'\r\n\r\n').join(''));
  return new Response(new ReadableStream({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close();}}));
}
test('native protocols decode bytewise UTF-8, CRLF, require valid completion',async()=>{
  const packets={
    chat:[{choices:[{delta:{content:'你好'}}]},{choices:[{finish_reason:'stop'}]},'[DONE]'],
    responses:[{type:'response.output_text.delta',delta:'你好'},{type:'response.completed',response:{status:'completed'}}],
    anthropic:[{type:'content_block_delta',delta:{type:'text_delta',text:'你好'}},{type:'message_delta',delta:{stop_reason:'end_turn'}},{type:'message_stop'}]
  };
  for(const [protocol,events] of Object.entries(packets)){
    let visible='';
    assert.equal(await consumeStream(stream(events),protocol,t=>{visible+=t;}),'你好');
    assert.equal(visible,'你好');
    let eligible=false;
    await consumeStream(stream(events),protocol,()=>{},undefined,()=>{eligible=true;});
    assert.equal(eligible,true);
    if(protocol!=='chat'){
      const extra=protocol==='responses'?{item:{type:'web_search_call'}}:{content_block:{type:'server_tool_use'}};
      await consumeStream(stream([extra,...events]),protocol,()=>{},undefined,()=>assert.fail('tool turn exported'));
    }
    await assert.rejects(consumeStream(stream(events.slice(0,1)),protocol,()=>{}),/提前结束/);
  }
  await assert.rejects(consumeStream(stream([{choices:[{delta:{tool_calls:[{}]}}]}]),'chat',()=>{}),/工具/);
});
test('local memory serializes edits, rejects credentials, forgets across restarts',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'memory-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=memoryStore(dir);
  await assert.rejects(store.remember('x PRIVATE','PRIVATE'),/凭据/);
  await assert.rejects(store.remember('api_key = abc',''),/凭据/);
  await Promise.all(['first','second'].map(text=>store.remember(text,'')));
  const d=await store.read();assert.equal(d.items.length,2);
  await store.enable(false);await assert.rejects(store.remember('third',''),/开启/);
  await store.forget(d.items[0].id);
  assert.doesNotMatch(await readFile(path.join(dir,'memory.json'),'utf8'),/first/);
  assert.equal((await memoryStore(dir).read()).enabled,false);
});
test('capture cancellation and dimension caps',()=>{
  assert.equal(decodeRegion(''),null);
  const bytes=Buffer.alloc(24);Buffer.from('89504e470d0a1a0a','hex').copy(bytes);
  bytes.writeUInt32BE(2001,16);bytes.writeUInt32BE(2000,20);
  assert.throws(()=>decodeRegion(bytes.toString('base64')),/更小/);
});
test('Windows compiles the native selector and checks clipped drag coordinates without taking a screenshot',
  {skip:process.platform!=='win32'},async()=>assert.equal(await captureRegion(new AbortController().signal,true),null));
