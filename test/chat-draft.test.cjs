'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

// Load the same scripts in the same order as the pet window, without Electron.
async function petWindow(copyDocument={}){
  const elements=new Map(),requests=[],highlights=new Map();
  class TestRange{
    setStart(node,start){this.node=node;this.start=start;}
    setEnd(node,end){assert.equal(node,this.node);this.end=end;}
    getBoundingClientRect(){
      return {top:this.node.top+this.start-get('messages').scrollTop};
    }
  }
  let complete,fail,delta,configure;
  class Element{
    dataset={};
    scrollHeight=0;scrollTop=0;clientHeight=0;
    children=[];value='';hidden=false;textContent='';
    classes=new Set();
    classList={add:name=>this.classes.add(name)};
    append(node){node.parent=this;this.children.push(node);}
    remove(){this.parent.children=this.parent.children.filter(node=>node!==this);}
    replaceChildren(){this.children=[];}
    get childElementCount(){return this.children.length;}
    querySelectorAll(selector){return this.children.filter(child=>child.classes.has(selector.slice(1)));}
    events=new Map();
    addEventListener(name,fn){this.events.set(name,fn);}
    emit(name){this.events.get(name)?.({type:name});}
    setAttribute(name,value){this[name]=value;}
    getBoundingClientRect(){return {top:0};}
    get firstChild(){return this.textNode??={data:this.textContent,top:this.top};}
    focus(){context.document.activeElement=this;}
  }
  function get(id){
    if(!elements.has(id))elements.set(id,new Element());
    return elements.get(id);
  }
  get('avatar').getContext=()=>({});
  get('with-history').checked=true;
  const bridge={
    config:async()=>({settings:{protocol:'demo',followCursor:true}}),
    layout(){},onState(){},onGaze(){},onImagePaste(){},onShowChat(){},onDelta(fn){delta=fn;},onConfig(fn){configure=fn;},
    async memories(){return {enabled:true,items:[{id:'one',text:'sample'}]};},
    async stop(){complete({stopped:true});},
    chat(text,batch,options){
      requests.push({text,batch,options});
      return new Promise((resolve,reject)=>{complete=resolve;fail=reject;});
    }
  };
  const context=vm.createContext({
    CSS:{highlights},Highlight:class{constructor(range){this.range=range;}},
    URL,window:{luce:bridge},document:{createRange:()=>new TestRange(),...copyDocument,getElementById:get,createElement:()=>new Element()},
    Image:class{},matchMedia:()=>({matches:false}),performance:{now:()=>0},requestAnimationFrame(){}
  });
  const ui=path.join(__dirname,'../src/ui');
  const html=readFileSync(path.join(ui,'index.html'),'utf8');
  for(const [,script] of html.matchAll(/<script src="([^"]+)"/g)){
    vm.runInContext(readFileSync(path.join(ui,script),'utf8'),context,{filename:script});
  }
  await Promise.resolve();
  get('chat-toggle').onclick();
  const input=get('message');
  return {
    input,requests,get,delta,configure,html,match:()=>highlights.get('chat-hit')?.range,focused:()=>context.document.activeElement,
    send:()=>get('send-form').onsubmit({preventDefault(){}}),
    complete:value=>complete(value),fail:()=>fail(Error('HTTP 429')),
    bubbles:role=>get('messages').children.filter(node=>node.className==='bubble '+role).map(node=>node.textContent)
  };
}

test('a failed plain chat restores the original draft for a manual retry without duplicate bubbles',async()=>{
  const pet=await petWindow();
  const draft='  第一行\n第二行  ';
  pet.input.value=draft;
  const pending=pet.send();
  assert.equal(pet.input.value,'');
  assert.equal(pet.requests[0].text,draft.trim());
  pet.fail();
  await pending;
  assert.equal(pet.input.value,draft);
  assert.deepEqual(pet.bubbles('user'),[]);
  assert.match(pet.bubbles('error').at(-1),/HTTP 429/);
  assert.match(pet.get('attachment-status').textContent,/手动/);
  assert.equal(pet.requests.length,1);
  const retry=pet.send();
  pet.complete({text:'成功'});
  await retry;
  assert.equal(pet.input.value,'');
  assert.deepEqual(pet.bubbles('user'),[draft.trim()]);
  assert.equal(pet.bubbles('assistant').at(-1),'成功');
  assert.equal(pet.requests.length,2);
});

test('a failed plain chat never overwrites text typed while waiting',async()=>{
  const pet=await petWindow();
  pet.input.value='原消息';
  const pending=pet.send();
  pet.input.value='新草稿';
  pet.fail();
  await pending;
  assert.equal(pet.input.value,'新草稿');
  assert.deepEqual(pet.bubbles('user'),['原消息']);
  assert.match(pet.bubbles('error').at(-1),/HTTP 429/);
  assert.equal(pet.requests.length,1);
});

test('only an explicit click copies the chosen completed reply as plain text',async()=>{
  const writes=[];
  let listener;
  const pet=await petWindow({
    addEventListener(type,fn){assert.equal(type,'copy');listener=fn;},
    removeEventListener(type,fn){assert.equal(fn,listener);listener=null;},
    execCommand(command){
      assert.equal(command,'copy');
      listener({preventDefault(){},clipboardData:{setData:(type,text)=>writes.push([type,text])}});
      return true;
    }
  });
  for(const reply of ['第一条\n保留换行','第二条']){
    pet.input.value='用户问题';
    const pending=pet.send();
    pet.complete({text:reply});
    await pending;
  }
  const buttons=pet.get('messages').children.flatMap(node=>node.children);
  assert.equal(buttons.length,2);
  buttons[0].onclick({isTrusted:false});
  assert.deepEqual(writes,[]);
  buttons[0].onclick({isTrusted:true});
  assert.deepEqual(writes,[['text/plain','第一条\n保留换行']]);
  assert.equal(listener,null);
});

test('streaming respects scrollback through completion and resumes near the bottom',async()=>{
  const pet=await petWindow();
  const messages=pet.get('messages');
  messages.clientHeight=200;
  let position=0;
  Object.defineProperties(messages,{
    scrollHeight:{get:()=>1000+messages.children.reduce((sum,node)=>
      sum+node.textContent.length*5+node.children.length*30,0)},
    scrollTop:{
      get:()=>position,
      set:value=>{position=Math.min(value,messages.scrollHeight-messages.clientHeight);}
    }
  });
  const bottom=()=>messages.scrollHeight-messages.clientHeight;
  pet.input.value='第一轮';
  const first=pet.send();
  messages.scrollTop=100;
  pet.delta('一'.repeat(50));
  assert.equal(position,100);
  pet.delta('二'.repeat(50));
  assert.equal(position,100);
  pet.complete({text:'一'.repeat(50)+'二'.repeat(50)});
  await first;
  assert.equal(position,100);

  pet.input.value='第二轮';
  const second=pet.send();
  pet.delta('三'.repeat(50));
  assert.equal(position,bottom());
  messages.scrollTop=bottom()-150;
  const reading=position;
  pet.delta('四'.repeat(50));
  assert.equal(position,reading);
  messages.scrollTop=bottom()-10;
  pet.delta('五'.repeat(50));
  assert.equal(position,bottom());
  pet.complete({text:'三'.repeat(50)+'四'.repeat(50)+'五'.repeat(50)});
  await second;
  assert.equal(position,bottom());
});

function keyboard(pet){
  let pending;
  pet.get('send-form').requestSubmit=()=>{pending=pet.send();};
  return {
    enter(options={}){
      let prevented=false;
      pet.input.onkeydown({key:'Enter',keyCode:13,isComposing:false,...options,
        preventDefault(){prevented=true;}});
      return prevented;
    },
    submitted:()=>pending
  };
}

for(const [name,options,ended] of [
  ['native composing flag',{isComposing:true},false],
  ['active composition without key flag',{},false],
  ['IME key code after compositionend',{keyCode:229},true]
]){
  test('candidate Enter never sends: '+name,async()=>{
    const pet=await petWindow(),keys=keyboard(pet);
    pet.input.emit('compositionstart');
    pet.input.value='你好';
    if(ended)pet.input.emit('compositionend');
    const consumed=keys.enter(options);
    assert.equal(pet.requests.length,0);
    assert.equal(consumed,false);
    if(!ended)pet.input.emit('compositionend');
    assert.equal(pet.input.value,'你好');
    assert.equal(keys.enter({shiftKey:true}),false);
    assert.equal(pet.requests.length,0);
    pet.input.value+='\n第二行';
    assert.equal(keys.enter(),true);
    assert.equal(pet.requests.length,1);
    assert.equal(pet.requests[0].text,'你好\n第二行');
    pet.complete({text:'收到'});
    await keys.submitted();
  });
}

test('held Enter cannot send the committed candidate and blur resets unfinished composition',async()=>{
  const pet=await petWindow(),keys=keyboard(pet);
  pet.input.value='候选词';
  pet.input.emit('compositionstart');
  keys.enter({isComposing:true});
  pet.input.emit('compositionend');
  assert.equal(keys.enter({repeat:true}),true);
  assert.equal(pet.requests.length,0);
  pet.input.emit('compositionstart');
  pet.input.emit('blur');
  pet.input.focus();
  assert.equal(keys.enter(),true);
  const first=keys.submitted();
  pet.delta('流式内容');
  pet.input.value='后续草稿';
  keys.enter();
  assert.equal(pet.requests.length,1);
  pet.complete({stopped:true});
  await first;
  assert.equal(pet.input.value,'后续草稿');
  const button=pet.send();
  assert.equal(pet.requests.length,2);
  pet.complete({text:'收到'});
  await button;
});

test('return to latest is a native keyboard button and leaves scrollback in control',async()=>{
  const pet=await petWindow();
  const list=pet.get('messages'),button=pet.get('chat-latest');
  assert.match(pet.html,/<button id="chat-latest" type="button" aria-controls="messages" hidden>↓ 回到最新<\/button>/);
  assert.equal(button.hidden,true);
  list.clientHeight=200;
  Object.defineProperty(list,'scrollHeight',{
    get:()=>900+(list.children.at(-1)?.textContent==='甲乙'?100:0)
  });
  let top=0;
  Object.defineProperty(list,'scrollTop',{
    get:()=>top,set:value=>{top=Math.min(value,list.scrollHeight-list.clientHeight);}
  });
  pet.input.value='长回复';
  const pending=pet.send();
  list.scrollTop=668;
  list.onscroll();
  assert.equal(button.hidden,true);
  list.scrollTop=667;
  list.onscroll();
  assert.equal(button.hidden,false);
  button.focus();
  pet.delta('甲');
  assert.equal(list.scrollTop,667);
  // Native buttons dispatch click with detail 0 on keyboard activation.
  button.onclick({detail:0});
  assert.equal(pet.focused(),list);
  assert.equal(button.hidden,true);
  assert.equal(list.scrollTop,700);
  pet.delta('乙');
  assert.equal(list.scrollTop,800);
  list.scrollTop=100;
  list.onscroll();
  button.focus();
  pet.delta('丙');
  pet.complete({text:'甲乙丙'});
  await pending;
  assert.equal(list.scrollTop,100);
  assert.equal(pet.focused(),button);
  assert.equal(button.hidden,false);
  list.scrollTop=700;
  list.onscroll();
  assert.equal(button.hidden,true);
  assert.equal(pet.focused(),list);
  list.scrollTop=100;
  list.onscroll();
  pet.configure({settings:{protocol:'demo',followCursor:true},clearedChat:true});
  assert.equal(list.childElementCount,0);
  assert.equal(button.hidden,true);
});

test('chat find navigates literal occurrences, respects Chinese IME and clears its local state',async()=>{
  const pet=await petWindow(),{get}=pet;
  const list=get('messages'),field=get('find-text'),count=get('find-count');
  pet.input.value='中文.*中文';
  const pending=pet.send();
  pet.complete({text:'回复中文'});
  await pending;
  list.clientHeight=300;
  list.scrollHeight=1200;
  list.children.at(-2).top=200;
  list.children.at(-1).top=700;
  get('pdf-preview').textContent='附件原文';
  pet.input.value='草稿';
  get('find-open').onclick();
  assert.equal(pet.focused(),field);
  const key=(options={})=>get('find-bar').onkeydown({key:'Enter',target:field,preventDefault(){},...options});
  const query=text=>{field.value=text;field.oninput();};
  field.oncompositionstart();
  query('中文');
  key();
  assert.equal(pet.match(),undefined);
  field.oncompositionend();
  assert.equal(count.textContent,'1 / 3');
  assert.equal(list.scrollTop,100);
  key({keyCode:229});
  key({isComposing:true});
  assert.equal(count.textContent,'1 / 3');
  key();
  assert.equal(pet.match().start,4);
  assert.equal(pet.match().end,6);
  get('find-next').onclick();
  assert.equal(list.scrollTop,602);
  assert.equal(count.textContent,'3 / 3');
  key();
  assert.equal(count.textContent,'1 / 3');
  key({shiftKey:true});
  assert.equal(count.textContent,'3 / 3');
  get('find-prev').onclick();
  assert.equal(count.textContent,'2 / 3');
  query('.*');
  assert.equal(count.textContent,'1 / 1');
  const top=list.scrollTop;
  for(const text of ['复制回复','附件原文','草稿','离线演示','没有这个词']){
    query(text);
    assert.equal(count.textContent,'无匹配');
    assert.equal(get('find-next').disabled,true);
    assert.equal(pet.match(),undefined);
  }
  key({key:'Escape'});
  assert.equal(list.scrollTop,top);
  assert.equal(field.value,'');
  assert.equal(pet.focused(),get('find-open'));
  assert.equal(pet.input.value,'草稿');
  assert.equal(pet.requests.length,1);
});

test('find pauses following even near bottom until latest is requested, and excludes partial text',async()=>{
  const pet=await petWindow(),{get}=pet;
  const list=get('messages'),field=get('find-text');
  pet.input.value='问题';
  const pending=pet.send();
  list.clientHeight=300;list.scrollHeight=1000;list.scrollTop=690;
  get('find-open').onclick();
  field.value='片段';field.oninput();
  pet.delta('片段');
  assert.equal(list.scrollTop,690);
  assert.equal(get('find-count').textContent,'无匹配');
  pet.complete({text:'片段'});
  await pending;
  assert.equal(get('find-count').textContent,'共 1 处');
  assert.equal(list.scrollTop,690);
  assert.equal(pet.focused(),field);
  list.scrollTop=100;list.onscroll();
  get('chat-latest').onclick();
  assert.equal(field.value,'');
  assert.equal(get('find-bar').hidden,true);
  assert.equal(list.scrollTop,1000);
  assert.equal(pet.focused(),list);
  get('find-open').onclick();
  field.value='私密';
  pet.configure({settings:{protocol:'demo',followCursor:true},clearedChat:true});
  assert.equal(field.value,'');
  assert.equal(get('find-bar').hidden,true);
});

test('find stays anchored across stop and next send until return to latest',async()=>{
  const pet=await petWindow(),{get}=pet;
  const list=get('messages'),field=get('find-text');
  list.clientHeight=300;
  list.scrollHeight=1200;
  pet.input.value='第一轮';
  const first=pet.send();
  pet.complete({text:'旧回复里的标记'});
  await first;
  const old=list.children.at(-1);
  old.top=350;

  pet.input.value='第二轮';
  const second=pet.send();
  pet.delta('标记：未完成');
  const partial=list.children.at(-1);
  pet.input.value='第三轮草稿';
  get('find-open').onclick();
  field.value='标记';
  field.oninput();
  assert.equal(get('find-count').textContent,'1 / 1');
  assert.equal(pet.match().node,old.firstChild);
  const anchor=list.scrollTop;
  assert.equal(anchor,old.top+old.textContent.indexOf(field.value)-list.clientHeight/3);
  await get('stop').onclick();
  await second;
  assert.equal(pet.focused(),field);
  assert.equal(pet.input.value,'第三轮草稿');
  assert.equal(list.scrollTop,anchor);
  assert.equal(partial.textContent,'标记：未完成');
  assert.match(partial.children[0].textContent,/已停止/);
  assert.equal(get('find-count').textContent,'1 / 1');
  assert.equal(pet.requests.length,2);

  pet.input.focus();
  const third=pet.send();
  assert.ok(!list.children.includes(partial));
  assert.deepEqual(pet.requests.map(r=>r.text),['第一轮','第二轮','第三轮草稿']);
  pet.delta('新的标记');
  assert.equal(get('find-count').textContent,'1 / 1');
  pet.complete({text:'新的标记'});
  await third;
  assert.equal(get('find-count').textContent,'1 / 2');
  assert.equal(pet.match().node,old.firstChild);
  assert.equal(list.scrollTop,anchor);
  assert.equal(get('chat-latest').hidden,false);
  get('chat-latest').onclick();
  assert.equal(field.value,'');
  assert.equal(pet.match(),undefined);
  assert.equal(pet.focused(),list);
  assert.equal(list.scrollTop,list.scrollHeight);
  assert.equal(pet.requests.length,3);
});

test('chat shows the configured destination mode without probing or exposing the address',async()=>{
  const pet=await petWindow();
  const label=()=>pet.get('connection').textContent;
  assert.equal(label(),'离线演示');
  pet.input.value='尚未发送';
  const change=(baseUrl,protocol='chat',model='fixture-local')=>{
    pet.configure({settings:{protocol,model,baseUrl},hasKey:true});
    return label();
  };
  for(const url of ['http://127.0.0.1:11434/v1','https://localhost/private','http://[::1]:8000']){
    assert.equal(change(url),'本机接口 · fixture-local');
  }
  for(const url of ['https://localhost.example/private','https://gateway.example/127.0.0.1']){
    assert.equal(change(url),'远程 API · fixture-local');
  }
  assert.equal(change('https://gateway.example','json','https://private.example/path'),'远程 API');
  assert.equal(change('invalid'),'请检查连接设置');
  assert.equal(change('https://gateway.example','demo'),'离线演示');
  assert.equal(pet.input.value,'尚未发送');
  assert.equal(pet.requests.length,0);
});

test('tool status follows protocol and selection without sending',async()=>{
  const pet=await petWindow();
  const hint=()=>pet.get('tool-status').textContent;
  for(const protocol of ['demo','json','unknown','chat','responses','anthropic']){
    pet.configure({settings:{protocol,tools:true,model:'sample',baseUrl:'https://example.invalid'}});
    if(protocol==='demo')assert.match(hint(),/离线演示不使用模型工具/);
    else if(['json','unknown'].includes(protocol))assert.match(hint(),/不支持工具/);
    else assert.match(hint(),/工具可用，执行前需确认/);
  }
  pet.get('memory-panel').open=true;
  await pet.get('memory-panel').ontoggle();
  const select=pet.get('memory-id');
  select.value='one';select.onchange();
  assert.match(hint(),/记忆，工具暂停/);
  select.value='';select.onchange();
  assert.match(hint(),/执行前需确认/);
  assert.equal(pet.requests.length,0);
});

for(const sendKey of ['enter','ctrl-enter']){
  test(sendKey+' protects IME, newlines, unrelated keys and held shortcuts',async()=>{
    const pet=await petWindow(),keys=keyboard(pet);
    const ctrlKey=sendKey==='ctrl-enter';
    pet.configure({settings:{protocol:'demo',sendKey}});
    pet.input.value='候选字';
    pet.input.emit('compositionstart');
    assert.equal(keys.enter({ctrlKey}),false);
    pet.input.emit('compositionend');
    for(const extra of [{keyCode:229},{isComposing:true},{shiftKey:true},{altKey:true},{metaKey:true},{key:'a'}]){
      assert.equal(keys.enter({ctrlKey,...extra}),false);
    }
    if(ctrlKey)assert.equal(keys.enter(),false);
    assert.equal(keys.enter({ctrlKey,repeat:true}),true);
    assert.equal(pet.requests.length,0);
    pet.input.value+='\n第二行';
    assert.equal(keys.enter({ctrlKey}),true);
    assert.equal(pet.requests[0].text,'候选字\n第二行');
    pet.complete({text:'收到'});
    await keys.submitted();
    pet.input.value='另一条草稿';
    assert.equal(keys.enter({ctrlKey,repeat:true}),true);
    assert.equal(pet.requests.length,1);
    assert.equal(pet.input.value,'另一条草稿');
  });
}

test('only complete ordinary replies offer up to eight explicit plain code copies',async()=>{
  const writes=[];
  let listener;
  const pet=await petWindow({
    addEventListener(type,fn){assert.equal(type,'copy');listener=fn;},
    removeEventListener(type,fn){assert.equal(fn,listener);listener=null;},
    execCommand(command){
      assert.equal(command,'copy');
      listener({preventDefault(){},clipboardData:{setData:(type,text)=>writes.push([type,text])}});
      return true;
    }
  });
  const last=()=>pet.get('messages').children.at(-1);
  async function reply(text,result){
    pet.input.value='看看代码';
    const pending=pet.send();
    pet.delta(text);
    assert.equal(last().children.length,0);
    pet.complete({text,...result});
    await pending;
    return last().children;
  }
  const js='  const hello = `你好`;\r\n  // <b>literal</b>  ';
  const text=['说明','```','   ','```','```js',js,'```','说明二','~~~~python','print("hi")','~~~~',
    '````md','```','正文','```','````','```txt','未闭合'].join('\r\n');
  const buttons=await reply(text,{exportId:'plain'});
  assert.equal(last().textContent,text);
  assert.deepEqual(buttons.map(b=>b.textContent),['复制回复','复制代码 1 · js','复制代码 2 · python','复制代码 3 · md']);
  buttons[1].onclick({isTrusted:false});
  assert.deepEqual(writes,[]);
  for(const button of buttons)button.onclick({isTrusted:true});
  assert.deepEqual(writes,[text,js,'print("hi")','```\r\n正文\r\n```'].map(s=>['text/plain',s]));
  assert.equal(listener,null);
  assert.equal(pet.requests.length,1);
  assert.equal((await reply(text,{})).length,1);
  assert.deepEqual((await reply(text,{stopped:true})).map(node=>node.className),['interrupted']);
  assert.equal((await reply('```js\nhello\n~~~',{exportId:'open'})).length,1);
  assert.equal((await reply('```\nx\n```\n'.repeat(10),{exportId:'many'})).length,9);
  assert.equal(writes.length,4);
});

test('font changes anchor the visible text or search hit and keep bottom following',async()=>{
  const pet=await petWindow(),get=pet.get,list=get('messages'),panel=get('workspace');
  const size=()=>Number(panel.dataset.chatFont);
  const setSize=chatFontSize=>pet.configure({settings:{protocol:'demo',chatFontSize}});
  pet.input.value='问题';
  const pending=pet.send();
  pet.complete({text:'字'.repeat(160)+'目标'});
  await pending;
  const bubble=list.children.at(-1),node=bubble.firstChild;
  list.clientHeight=180;
  let position=0;
  Object.defineProperties(list,{
    scrollHeight:{get:()=>size()*120},
    scrollTop:{get:()=>position,set:v=>{position=Math.max(0,Math.min(v,list.scrollHeight-list.clientHeight));}}
  });
  for(const b of list.children)b.getBoundingClientRect=()=>({top:-200,bottom:-100});
  Object.defineProperty(node,'top',{get:()=>size()*20});
  bubble.getBoundingClientRect=()=>({top:node.top-position,bottom:node.top+200-position});
  list.scrollTop=350;
  pet.input.value='未发草稿🌙';
  setSize(18);
  assert.equal(list.scrollTop,430);
  assert.equal(node.top+70-position,0);
  get('find-open').onclick();
  const field=get('find-text');
  field.value='目标';field.oninput();
  const match=pet.match();
  assert.equal(match.getBoundingClientRect().top,60);
  setSize(12);
  assert.equal(pet.match(),match);
  assert.equal(match.getBoundingClientRect().top,60);
  assert.equal(pet.input.value,'未发草稿🌙');
  assert.equal(pet.requests.length,1);
  get('chat-latest').onclick();
  setSize(18);
  assert.equal(position,list.scrollHeight-list.clientHeight);
  assert.equal(get('chat-latest').hidden,true);
});
