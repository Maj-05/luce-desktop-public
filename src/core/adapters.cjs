'use strict';
const { endpoint } = require('./settings.cjs');
const {supportsAttachments, unsupported, safetyInstruction, attachmentContent} = require('./attachments.cjs');
const {consumeStream}=require('./stream.cjs');
const MAX_BYTES = 1_048_576;
async function readLimited(response) {
  if (!response.body) throw new Error('API 返回空响应。');
  const reader = response.body.getReader();
  const bytes = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) throw new Error('API 响应超过 1 MiB，已中止。');
      bytes.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(bytes).toString('utf8'));
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error('API 没有返回有效的 JSON，请检查协议和地址。');
    throw e;
  } finally { await reader.cancel().catch(() => {}); }
}
async function post(settings, key, body, fetcher, signal, onDelta) {
  const headers = {'Content-Type':'application/json','Accept':'application/json'};
  if (settings.protocol === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    if (key) headers['x-api-key'] = key;
  } else if (key) headers.Authorization = 'Bearer ' + key;
  const timeout = AbortSignal.timeout(40000);
  let response;
  try {
    response = await fetcher(endpoint(settings), {method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:signal ? AbortSignal.any([signal,timeout]) : timeout});
  } catch { throw new Error('无法连接 API：请检查地址、本机服务或网络；不会跟随重定向。'); }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const hints = {
      401: '请在设置中填写或更换此地址的 API Key，再测试连接。',
      403: '请检查此 Key 是否有权使用所选模型和接口。',
      404: '请核对完整请求地址和模型 ID，再测试连接。',
      429: '服务商限制了请求，请检查额度或稍后重试。'
    };
    throw new Error('API 返回 HTTP ' + response.status + '。' +
      (hints[response.status] || '请核对模型、协议和地址，再测试连接。'));
  }
  if(onDelta&&response.headers.get('content-type')?.includes('text/event-stream'))return {streamText:await consumeStream(response,settings.protocol,onDelta,signal)};
  return {json:await readLimited(response)};
}
const params = t => ({type:'object',properties:t.properties,required:Object.keys(t.properties),additionalProperties:false});
const toolSpec = (protocol,t) => {
  const f={name:t.name,description:t.description,parameters:params(t)};
  if (protocol==='chat') return {type:'function',function:f};
  if (protocol==='responses') return {type:'function',...f,strict:true};
  return {name:t.name,description:t.description,input_schema:params(t)};
};
function requiredList(v) { if (!Array.isArray(v)) throw new Error('API 响应结构与所选协议不匹配。'); return v; }
const stringify = v => typeof v==='string' ? v : JSON.stringify(v ?? {});
const clip = s => typeof s === 'string' ? s.slice(0,24000) : '';
function chatAdapter() { return {
  begin: (h,s) => [...(s.persona?[{role:'system',content:s.persona}]:[]),...h],
  body: (s,m,tools) => ({model:s.model,messages:m,stream:false,...(tools.length?{tools:tools.map(t=>toolSpec('chat',t))}:{})}),
  parse: data => {
    const msg=data.choices?.[0]?.message;
    if (!msg) throw new Error('API 缺少 choices[0].message。');
    const tool_calls=msg.tool_calls ?? [];
    return {text:clip(msg.content),carry:[{role:'assistant',content:clip(msg.content)||null,...(tool_calls.length?{tool_calls}: {})}],calls:requiredList(tool_calls).map(c=>({id:c.id,name:c.function?.name,args:c.function?.arguments}))};
  },
  outputs: rs => rs.map(r=>({role:'tool',tool_call_id:r.id,content:r.output}))
};}
function responsesAdapter() { return {
  begin: h => h.map(m=>({role:m.role,content:m.content})),
  body: (s,input,tools) => ({model:s.model,input,instructions:s.persona||undefined,store:false,include:['reasoning.encrypted_content'],...(tools.length?{tools:tools.map(t=>toolSpec('responses',t))}:{})}),
  parse: data => {
    if (data.status==='incomplete') throw new Error('模型返回不完整，请缩短请求后重试。');
    const output=requiredList(data.output);
    return {text:clip(output.flatMap(i=>i.type==='message'?(i.content??[]):[]).map(p=>p.type==='output_text'?p.text:p.type==='refusal'?p.refusal:'').join('\n')),carry:output,calls:output.filter(i=>i.type==='function_call').map(i=>({id:i.call_id,name:i.name,args:i.arguments}))};
  },
  outputs: rs => rs.map(r=>({type:'function_call_output',call_id:r.id,output:r.output}))
};}
function anthropicAdapter() { return {
  begin:h=>[...h],
  body:(s,messages,tools)=>({model:s.model,system:s.persona||undefined,max_tokens:2048,messages,...(tools.length?{tools:tools.map(t=>toolSpec('anthropic',t))}:{})}),
  parse: data=>{
    const content=requiredList(data.content);
    return {text:clip(content.filter(x=>x.type==='text').map(x=>x.text).join('\n')),carry:[{role:'assistant',content}],calls:content.filter(x=>x.type==='tool_use').map(x=>({id:x.id,name:x.name,args:stringify(x.input)}))};
  },
  outputs:rs=>[{role:'user',content:rs.map(r=>({type:'tool_result',tool_use_id:r.id,content:r.output}))}]
};}
function jsonAdapter() { return {
  begin:h=>h,
  body:(s,messages)=>({model:s.model,persona:s.persona,messages}),
  parse:data=>({text:clip(data.reply),calls:[],carry:[]}),
  outputs:()=>[]
};}
const adapters = {chat:chatAdapter(),responses:responsesAdapter(),anthropic:anthropicAdapter(),json:jsonAdapter()};
async function ask({settings,key,history,attachments=[],tools=[],runTool,fetcher=fetch,signal,onDelta}) {
  if (attachments.length) {
    if (!supportsAttachments(settings.protocol)) throw new Error(unsupported);
    tools=[];
    settings={...settings,persona:[settings.persona,safetyInstruction].filter(Boolean).join('\n\n')};
    const last=history.at(-1);
    history=[...history.slice(0,-1),{...last,content:attachmentContent(settings.protocol,last.content,attachments)}];
  }
  const adapter=adapters[settings.protocol];
  if (settings.protocol==='demo') {
    const last=history.at(-1).content;
    if (/^\s*\/time\s*$/.test(last) && tools.some(t=>t.name==='local_time')) {
      const result=await runTool({name:'local_time',id:'demo-time',args:'{}'});
      if (result.status==='ok') return '本机时间：'+result.value;
      return result.status==='denied'?'好，我没有读取时间。':'本机时间暂时不可用。';
    }
    return '我在。现在是离线演示，没有发送网络请求。想正式聊天的话，在「设置」填入你选的模型和 API 地址。';
  }
  if (!adapter) throw new Error('未知 API 协议。');
  let state=adapter.begin(history,settings);
  let calls=0;
  for(let round=0;round<=3;round++) {
    signal?.throwIfAborted();
    const stream=onDelta&&!tools.length&&settings.protocol!=='json';
    const body=adapter.body(settings,state,tools);
    if(stream)body.stream=true;
    const response=await post(settings,key,body,fetcher,signal,stream?onDelta:null);
    signal?.throwIfAborted();
    if(response.streamText!==undefined)return response.streamText;
    const result=adapter.parse(response.json);
    if (!result.calls.length) {
      if (!result.text) throw new Error('模型没有返回可显示的文字。');
      return result.text;
    }
    if (result.calls.some(c=>typeof c.id!=='string'||!c.id||c.id.length>256) || new Set(result.calls.map(c=>c.id)).size!==result.calls.length) throw new Error('模型返回了无效的工具调用 ID。');
    calls+=result.calls.length;
    if (!tools.length || calls>6 || round===3) throw new Error('工具未启用或已达单次对话的调用上限。');
    const outputs=[];
    for (const call of result.calls) outputs.push({id:call.id,output:JSON.stringify(await runTool(call))});
    state=[...state,...result.carry,...adapter.outputs(outputs)];
  }
  throw new Error('没有收到最终回复。');
}
module.exports={ask,adapters};
