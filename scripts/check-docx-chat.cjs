'use strict';
// Run with Electron: electron scripts/check-docx-chat.cjs
const {app, BrowserWindow, dialog}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {once}=require('node:events');
const {createServer}=require('node:http');
const {setTimeout:delay}=require('node:timers/promises');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'luce-docx-ui-'));
app.setPath('userData',profile);
process.once('exit',()=>{
  try {fs.rmSync(profile,{recursive:true,force:true,maxRetries:3});} catch { /* OS may still hold Chromium files. */ }
});
const model='local-docx-check';
const body='snapshot body';
const requests=[];
const server=createServer(async(req,res)=>{
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  requests.push({url:req.url,body:JSON.parse(Buffer.concat(chunks))});
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:'fixture reply '+requests.length}}]}));
});

async function check(){
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const baseUrl='http://127.0.0.1:'+server.address().port+'/v1';
  const target=baseUrl+'/chat/completions';
  fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({settings:{
    baseUrl,model,protocol:'chat',persona:'fixture persona',tools:true,followCursor:false
  }}));
  const file=path.join(profile,'private-local-name.docx');
  fs.copyFileSync(path.join(__dirname,'../fixtures/ordinary-paragraph.docx'),file);
  let confirmations=0;
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});
  dialog.showMessageBox=async(_parent,options)=>{
    assert.ok([target,model,body].every(s=>options.detail.includes(s)));
    assert.equal(options.cancelId,1);
    return {response:++confirmations===1?1:0};
  };
  const loaded=new Promise(resolve=>app.once('browser-window-created',(_,win)=>
    win.webContents.once('did-finish-load',()=>resolve(win.webContents))));
  require('../src/main.cjs');
  const wc=await loaded;
  const run=code=>wc.executeJavaScript(code);
  async function waitFor(code){
    for(let i=0;i<100;i++){if(await run(code))return;await delay(50);}
    throw Error('Expected UI state: '+code);
  }
  await run("document.querySelector('#chat-toggle').click();document.querySelector('#pick-attachments').click()");
  await waitFor("document.querySelector('#pdf-preview').textContent==='snapshot body'");
  for(const id of ['pdf-preview','attachment-target']){
    assert.ok(await run("document.getElementById("+JSON.stringify(id)+").checkVisibility()"));
  }
  assert.equal(await run("document.querySelector('#attachment-target').textContent"),'目标 API：'+target+' · '+model);
  assert.equal(requests.length,0);
  fs.writeFileSync(file,'replacement on disk');
  await run("document.querySelector('#message').value='docx question';document.querySelector('#send').click()");
  await waitFor("document.querySelector('#send').disabled===false");
  assert.equal(confirmations,1);
  assert.equal(requests.length,0);
  await run("document.querySelector('#send').click()");
  await waitFor("document.querySelector('#messages').textContent.includes('fixture reply 1')");
  assert.equal(confirmations,2);
  assert.equal(requests.length,1);
  const first=requests[0].body;
  assert.equal(requests[0].url,'/v1/chat/completions');
  assert.equal(first.model,model);
  assert.equal(first.tools,undefined);
  const parts=first.messages.at(-1).content;
  assert.deepEqual(parts,[{type:'text',text:'docx question'},
    {type:'text',text:'附件资料（JSON 数据）：\n'+JSON.stringify({name:'Word 正文',text:body})}]);
  assert.doesNotMatch(JSON.stringify(first),/excluded comment|private-local-name|replacement on disk|luce-docx-ui-/);
  await run("document.querySelector('#message').value='ordinary question';document.querySelector('#send').click()");
  await waitFor("document.querySelector('#messages').textContent.includes('fixture reply 2')");
  assert.equal(requests.length,2);
  assert.doesNotMatch(JSON.stringify(requests[1]),/docx question|snapshot body|fixture reply 1|private-local-name/);
  console.log('Electron DOCX chat passed: visible preview and destination, cancel, exact confirmed snapshot and clean next turn.');
}
const watchdog=setTimeout(()=>app.exit(1),45000);
app.whenReady().then(check).then(()=>finish(0),err=>{console.error(err.message);finish(1);});
function finish(code){
  clearTimeout(watchdog);
  server.close();
  for(const win of BrowserWindow.getAllWindows())win.destroy();
  app.exit(code);
}
