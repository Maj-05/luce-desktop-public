'use strict';
// Use the application and PDF resources extracted from the actual portable EXE.
const {app,BrowserWindow,dialog}=require('electron');
const {createHash}=require('node:crypto');
const {readFileSync,mkdtempSync,writeFileSync}=require('node:fs');
const {createServer}=require('node:http');
const {tmpdir}=require('node:os');
const {setTimeout:delay}=require('node:timers/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {fixturePdf,line}=require('../fixtures/pdf.cjs');
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const profile=mkdtempSync(path.join(tmpdir(),'luce-pdf-check-'));
app.setPath('userData',profile);

async function check() {
  const root=process.env.LUCE_PACKAGED_RESOURCES;
  assert.ok(root && path.isAbsolute(root));
  const unpacked=path.join(root,'pdf');
  assert.equal(digest(path.join(unpacked,'pdfium.wasm')),digest(require.resolve('@embedpdf/pdfium/pdfium.wasm')));
  assert.equal(digest(path.join(unpacked,'worker.cjs')),digest(path.join(__dirname,'../src/pdf/worker.cjs')));
  const file=path.join(profile,'fixture.pdf');
  writeFileSync(file,fixturePdf([line('unselected-one'),line('portable page two')]));
  const requests=[];
  const server=createServer(async(req,res)=>{
    const data=[];
    for await(const chunk of req)data.push(chunk);
    requests.push(JSON.parse(Buffer.concat(data)));
    const request=requests.at(-1);
    if(request.model==='needs-key'||request.model==='missing-model'){
      res.writeHead(request.model==='needs-key'?401:404);
      return res.end('private-provider-body-for-test');
    }
    res.writeHead(200,{'Content-Type':'application/json'});
    const parts=requests.at(-1).messages.at(-1).content;
    const reply=Array.isArray(parts)&&parts.some(p=>p.type==='image_url')?'pasted-image-private-reply':'fixture reply';
    res.end(JSON.stringify({choices:[{message:{content:reply}}]}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const baseUrl='http://127.0.0.1:'+server.address().port+'/v1';
    // Substitute only the native chooser and confirmation. All controls, IPC,
    // preloads, main-process handlers and the HTTP adapter come from app.asar.
    let choice=1, confirmations=0, expectedAttachment=/fixture\.pdf.*2–2/;
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});
    dialog.showMessageBox=async(_parent,options)=>{
      assert.match(options.detail,expectedAttachment);
      assert.ok(options.detail.includes(baseUrl+'/chat/completions'));
      confirmations++;
      return {response:choice};
    };
    const loaded=new Promise(resolve=>app.once('browser-window-created',(_,w)=>
      w.webContents.once('did-finish-load',()=>resolve(w.webContents))));
    require(path.join(root,'app.asar','src','main.cjs'));
    const wc=await loaded;
    const run=script=>wc.executeJavaScript(script);
    async function until(script){
      for(let tries=0;tries<120;tries++){if(await run(script))return;await delay(50);}
      throw Error('Timed out waiting for '+script+'; '+await run("document.querySelector('#attachment-status').textContent"));
    }
    await require('./check-first-use.cjs')({wc,run,until,requests,baseUrl,profile,BrowserWindow});
    requests.length=0;
    await run("document.querySelector('#pick-pdf').click()");
    await until("!document.querySelector('#pdf-range').hidden");
    await run("document.querySelector('#pdf-first').value='2';document.querySelector('#pdf-last').value='2';document.querySelector('#pdf-extract').click()");
    await until("document.querySelector('#pdf-preview').textContent==='portable page two'");
    assert.equal(requests.length,0);
    await run("document.querySelector('#message').value='PDF test';document.querySelector('#send').click()");
    await until("document.querySelector('#stop').hidden");
    assert.equal(confirmations,1);assert.equal(requests.length,0);
    choice=0;
    await run("document.querySelector('#send').click()");
    await until("document.querySelector('#attachment-preview').hidden && document.querySelector('#stop').hidden");
    assert.equal(requests.length,1);assert.equal(confirmations,2);
    const data=requests[0].messages.at(-1).content;
    assert.equal(JSON.parse(data[1].text.split('\n')[1]).text,'portable page two');
    assert.equal(requests[0].tools,undefined);
    assert.doesNotMatch(JSON.stringify(requests[0]),/unselected-one|%PDF|JVBER/);
    await run("document.querySelector('#message').value='next turn';document.querySelector('#send').click()");
    await until("document.querySelector('#stop').hidden");
    assert.equal(requests.length,2);
    assert.doesNotMatch(JSON.stringify(requests[1]),/portable page two|unselected-one|PDF test|fixture\.pdf/);
    console.log('Portable EXE: packaged Electron UI and PDFium verified. Only approved page two reached localhost; cancel and history checks passed.');
    expectedAttachment=/粘贴图片\.png/;
    await require('./check-packaged-paste.cjs')({wc,run,until,requests,confirm:value=>{choice=value;}});
    assert.equal(confirmations,4);
  }finally{server.close();}
}
app.whenReady().then(check).then(()=>app.exit(0)).catch(err=>{console.error(err);app.exit(1);});
