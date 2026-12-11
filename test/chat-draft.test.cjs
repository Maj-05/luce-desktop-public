'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

// Load the same scripts in the same order as the pet window, without Electron.
async function petWindow(copyDocument={}){
  const elements=new Map(),requests=[];
  let complete,fail,delta;
  class Element{
    children=[];value='';hidden=false;textContent='';
    classList={add:()=>{}};
    append(node){node.parent=this;this.children.push(node);}
    remove(){this.parent.children=this.parent.children.filter(node=>node!==this);}
    get childElementCount(){return this.children.length;}
    querySelectorAll(){return [];}
    focus(){}
  }
  function get(id){
    if(!elements.has(id))elements.set(id,new Element());
    return elements.get(id);
  }
  get('avatar').getContext=()=>({});
  get('with-history').checked=true;
  const bridge={
    config:async()=>({settings:{protocol:'demo',followCursor:true}}),
    layout(){},onState(){},onGaze(){},onImagePaste(){},onShowChat(){},onDelta(fn){delta=fn;},onConfig(){},
    chat(text,batch,options){
      requests.push({text,batch,options});
      return new Promise((resolve,reject)=>{complete=resolve;fail=reject;});
    }
  };
  const context=vm.createContext({
    window:{luce:bridge},document:{...copyDocument,getElementById:get,createElement:()=>new Element()},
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
    input,requests,get,delta,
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
