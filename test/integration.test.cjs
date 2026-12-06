'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {ask}=require('../src/core/adapters.cjs');
const {normalize,endpoint,binding,DEFAULT}=require('../src/core/settings.cjs');
const {defs,makeRunner}=require('../src/core/tools.cjs');
const history=[{role:'user',content:'你好'}];
async function server(t,handler) {
  const s=createServer(async(req,res)=>{
    try {
      const cs=[];for await (const c of req) cs.push(c);
      const d=await handler(req,JSON.parse(Buffer.concat(cs).toString()));
      if(d.redirect) {res.writeHead(307,{Location:d.redirect});res.end();return;}
      res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(d));
    }catch(e){res.writeHead(500);res.end('mock route failed: '+e.message);t.diagnostic(e.stack);}
  });
  await new Promise((r,j)=>{s.once('error',j);s.listen(0,'127.0.0.1',r);});
  t.after(()=>new Promise(r=>s.close(r)));
  return 'http://127.0.0.1:'+s.address().port;
}
function config(protocol,baseUrl){return normalize({...DEFAULT,protocol,baseUrl,model:'mock-model',persona:'请用中文直说'});}
test('Chat Completions: POST, persona, credentials, tool result round trip',async t=>{
  let steps=0;
  const base=await server(t,(req,b)=>{
    assert.equal(req.url,'/v1/chat/completions');assert.equal(req.headers.authorization,'Bearer test-key');assert.deepEqual(b.messages[0],{role:'system',content:'请用中文直说'});
    assert.equal(b.tools[0].function.name,'local_time');
    if(++steps===1)return {choices:[{message:{role:'assistant',content:null,tool_calls:[{id:'tool_1',type:'function',function:{name:'local_time',arguments:'{}'}}]}}]};
    assert.equal(b.messages.at(-1).tool_call_id,'tool_1');assert.match(b.messages.at(-1).content,/denied/);
    return {choices:[{message:{content:'没有读取，尊重你的选择。'}}]};
  });
  const text=await ask({settings:config('chat',base+'/v1'),key:'test-key',history,tools:[defs[0]],runTool:async (c)=>{assert.equal(c.name,'local_time');return {status:'denied'};}});
  assert.equal(steps,2);assert.equal(text,'没有读取，尊重你的选择。');
});
test('Responses: stateless function replay retains call ID and reasoning',async t=>{
  let steps=0;const reason={type:'reasoning',id:'reason_1',summary:[],encrypted_content:'fixture'};
  const call={type:'function_call',call_id:'act_1',name:'local_time',arguments:'{}'};
  const base=await server(t,(req,b)=>{
    assert.equal(req.url,'/v1/responses');assert.equal(b.instructions,'请用中文直说');assert.equal(b.store,false);assert.deepEqual(b.include,['reasoning.encrypted_content']);assert.equal(b.tools[0].name,'local_time');
    if(++steps===1)return {status:'completed',output:[reason,call]};
    assert.deepEqual(b.input.slice(-3),[reason,call,{type:'function_call_output',call_id:'act_1',output:'{"status":"ok"}'}]);
    return {status:'completed',output:[{type:'message',content:[{type:'output_text',text:'Responses 成功'}]}]};
  });
  const text=await ask({settings:config('responses',base+'/v1/responses'),history,tools:[defs[0]],runTool:async()=>({status:'ok'})});
  assert.equal(text,'Responses 成功');assert.equal(steps,2);
});
test('Anthropic Messages: native credentials plus tool-use round trip',async t=>{
  let steps=0;const base=await server(t,(req,b)=>{
    assert.equal(req.url,'/v1/messages');assert.equal(req.headers['x-api-key'],'test-a');assert.equal(req.headers.authorization,undefined);
    assert.equal(b.system,'请用中文直说');assert.equal(b.tools[0].input_schema.type,'object');
    if(++steps===1)return {content:[{type:'tool_use',id:'a1',name:'local_time',input:{}}]};
    assert.equal(b.messages.at(-1).content[0].tool_use_id,'a1');
    return {content:[{type:'text',text:'Anthropic 成功'}]};
  });
  assert.equal(await ask({settings:config('anthropic',base+'/v1'),history,key:'test-a',tools:[defs[0]],runTool:async()=>({status:'ok'})}),'Anthropic 成功');
});
test('custom gateway path and local demo no-network',async t=>{
  const base=await server(t,(req,b)=>{assert.equal(req.url,'/custom/abc');assert.deepEqual(b,{model:'mock-model',persona:'请用中文直说',messages:history});return {reply:'Gateway 成功'};});
  assert.equal(await ask({settings:config('json',base+'/custom/abc'),history}),'Gateway 成功');
  assert.match(await ask({settings:DEFAULT,history,fetcher:()=>assert.fail('demo sent a request')}),/离线演示/);
});
test('reject unknown tools and invalid inputs; denial does not write; notes are scoped',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'luce-app-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  let approved=0;const deny=makeRunner({dir,approve:async()=>{approved++;return false;}});
  assert.equal((await deny({name:'shell',args:'{}'})).status,'unsupported');
  assert.equal((await deny({name:'add_note',args:'{"text":"x","path":"elsewhere"}'})).status,'invalid_arguments');
  assert.equal(approved,0);
  assert.equal((await deny({name:'add_note',args:'{"text":"x"}'})).status,'denied');
  await assert.rejects(readFile(path.join(dir,'notes.json')), {code:'ENOENT'});
  const run=makeRunner({dir,approve:async()=>true});
  assert.equal((await run({name:'add_note',args:'{"text":"Luce 测试笔记"}'})).saved,true);
  assert.equal((await run({name:'list_notes',args:'{}'})).notes[0].text,'Luce 测试笔记');
});
test('HTTP transport restricted to localhost, rejects embedded credentials and redirects',async t=>{
  assert.throws(()=>config('chat','http://example.com/v1'));
  assert.throws(()=>config('chat','https://user:pw@example.com/v1'));
  assert.throws(()=>config('chat','https://example.com/v1?secret=1'));
  assert.notEqual(binding(config('chat','https://a.test/v1')),binding(config('chat','https://b.test/v1')));
  assert.equal(endpoint(config('chat','https://a.test/v1/chat/completions')),'https://a.test/v1/chat/completions');
  const base=await server(t,()=>({redirect:'http://127.0.0.1:1/never'}));
  await assert.rejects(ask({settings:config('chat',base+'/v1'),history,key:'fake'}),/重定向/);
});
test('tool calls are bounded and never run if disabled',async t=>{
  const base=await server(t,()=>({choices:[{message:{tool_calls:[{id:'unchanged',type:'function',function:{name:'local_time',arguments:'{}'}}]}}]}));
  let calls=0;const runTool=async()=>{calls++;return {status:'ok'};};
  await assert.rejects(ask({settings:config('chat',base+'/v1'),history,runTool}),/工具未启用/);assert.equal(calls,0);
  await assert.rejects(ask({settings:config('chat',base+'/v1'),history,tools:[defs[0]],runTool}),/上限/);assert.equal(calls,3);
});
test('atlas has transparent 1536 × 2288 RGBA grid and known signature',async()=>{
  const b=await readFile(path.join(__dirname,'../assets/luce.png'));
  assert.equal(b.subarray(1,4).toString(),'PNG');
  assert.equal(b.readUInt32BE(16),1536);assert.equal(b.readUInt32BE(20),2288);
  assert.equal(b[25],6);
});

test('HTTP errors explain recovery without echoing the response body or credential',async()=>{
  const hints={401:/Key/,403:/有权/,404:/请求地址和模型/,429:/稍后/,500:/协议/};
  for(const [status,hint] of Object.entries(hints)){
    const fetcher=async()=>new Response('private-body-marker',{status:Number(status)});
    await assert.rejects(ask({settings:config('chat','https://api.example/v1'),key:'fixture-key-only',history,fetcher}),err=>{
      assert.match(err.message,new RegExp('HTTP '+status));assert.match(err.message,hint);
      assert.doesNotMatch(err.message,/private-body-marker|fixture-key-only/);return true;
    });
  }
});
