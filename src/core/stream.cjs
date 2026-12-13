'use strict';
// Event-stream framing is independent of network and UTF-8 chunk boundaries.
async function consumeStream(response,protocol,onDelta,signal,onPlainComplete){
  let plain=true;
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let buffer='',data=[],text='',bytes=0,finished=false,validStop=false;
  function event(){
    if(!data.length)return;
    const payload=data.join('\n'); data=[];
    if(protocol==='chat'&&payload==='[DONE]'){finished=validStop;return;}
    let value;
    try{value=JSON.parse(payload);}catch{throw new Error('流式事件格式不正确。');}
    if(value.error||['error','response.failed','response.incomplete'].includes(value.type))throw new Error('模型未完成回复。');
    let delta;
    if(protocol==='chat'){
      const choice=value.choices?.[0];
      if(choice?.delta?.tool_calls||choice?.delta?.function_call)throw new Error('本轮不接受流式工具调用。');
      if(choice?.finish_reason){if(choice.finish_reason!=='stop')throw new Error('模型未完成回复。');validStop=true;}
      delta=choice?.delta?.content;
    }else if(protocol==='responses'){
      const ordinary=item=>item?.type==='reasoning'||(item?.type==='message'&&item.status!=='incomplete');
      if(value.item&&!ordinary(value.item))plain=false;
      const output=value.response?.output;
      if(output&&(!Array.isArray(output)||!output.every(ordinary)))plain=false;
      if(value.item?.type==='function_call')throw new Error('本轮不接受流式工具调用。');
      if(value.type==='response.completed')finished=value.response?.status==='completed';
      if(['response.output_text.delta','response.refusal.delta'].includes(value.type))delta=value.delta;
    }else{
      if(value.content_block&&!['text','thinking','redacted_thinking'].includes(value.content_block.type))plain=false;
      if(value.content_block?.type==='tool_use')throw new Error('本轮不接受流式工具调用。');
      if(value.type==='message_delta')validStop=['end_turn','stop_sequence'].includes(value.delta?.stop_reason);
      if(value.type==='message_stop')finished=validStop;
      if(value.delta?.type==='text_delta')delta=value.delta.text;
    }
    if(typeof delta==='string'&&delta){text+=delta;if(text.length>24000)throw new Error('回复过长。');onDelta(delta);}
  }
  try{
    while(!finished){
      signal?.throwIfAborted();
      const part=await reader.read();
      if(part.done)break;
      bytes+=part.value.byteLength;
      if(bytes>4*1024*1024)throw new Error('流式回复超过上限。');
      buffer+=decoder.decode(part.value,{stream:true});
      let i;
      while(!finished&&(i=buffer.indexOf('\n'))>=0){
        const line=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);
        if(!line)event();
        else if(line.startsWith('data:'))data.push(line.slice(5).replace(/^ /,''));
      }
    }
    if(!finished||!text)throw new Error('回复流提前结束。');
    if(plain)onPlainComplete?.();
    return text;
  }finally{await reader.cancel().catch(()=>{});}
}
module.exports={consumeStream};
