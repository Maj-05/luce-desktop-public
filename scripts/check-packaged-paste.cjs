'use strict';
const assert=require('node:assert/strict');
const {BrowserWindow,clipboard,ClipboardItem,nativeImage}=require('electron');

module.exports=async function checkPackagedPaste({wc,run,until,requests,confirm}) {
  assert.ok(process.platform==='win32' && process.env.GITHUB_ACTIONS==='true','Requires an isolated Windows CI runner');
  const requestCount=requests.length;
  const image=nativeImage.createFromBitmap(Buffer.from([0,0,255,255,255,0,0,255]),{width:2,height:1});
  const png=new Blob([image.toPNG()],{type:'image/png'});
  const writeImage=(extra={})=>clipboard.write([new ClipboardItem({...extra,'image/png':png})]);
  const focus=()=>run("document.querySelector('#message').focus()");
  async function paste(){
    BrowserWindow.fromWebContents(wc).focus();wc.focus();await focus();
    wc.sendInputEvent({type:'keyDown',keyCode:'V',modifiers:['control']});
    wc.sendInputEvent({type:'keyUp',keyCode:'V',modifiers:['control']});
  }
  try{
    await clipboard.writeText('ordinary');
    await paste();
    await until("document.querySelector('#message').value==='ordinary'");
    await writeImage({'text/plain':' mixed'});
    await paste();
    await until("document.querySelector('#message').value==='ordinary mixed'");
    assert.equal(await run("document.querySelector('#attachment-preview').hidden"),true);

    await writeImage();await paste();
    await until("!document.querySelector('#attachment-preview').hidden && document.querySelector('#shot-preview').naturalWidth===2");
    const preview=await run("document.querySelector('#shot-preview').src");
    assert.equal(await run("document.querySelector('#message').value"),'ordinary mixed');
    assert.equal(requests.length,requestCount);
    await writeImage();await paste();
    await until("document.querySelector('#attachment-status').textContent.includes('移除')");
    assert.equal(await run("document.querySelector('#shot-preview').src"),preview);

    confirm(1);
    await run("document.querySelector('#message').value='pasted-image-question';document.querySelector('#send').click()");
    await until("document.querySelector('#stop').hidden");
    assert.equal(requests.length,requestCount);
    assert.equal(await run("document.querySelector('#message').value"),'pasted-image-question');
    confirm(0);
    await run("document.querySelector('#send').click()");
    await until("document.querySelector('#attachment-preview').hidden && document.querySelector('#stop').hidden");
    assert.equal(requests.length,requestCount+1);
    const parts=requests.at(-1).messages.at(-1).content;
    assert.equal(parts.length,2);
    assert.equal(parts[1].image_url.url,preview);
    assert.deepEqual(nativeImage.createFromDataURL(preview).toBitmap(),image.toBitmap());
    assert.equal(requests.at(-1).tools,undefined);
    await run("document.querySelector('#message').value='after pasted image';document.querySelector('#send').click()");
    await until("document.querySelector('#stop').hidden");
    assert.equal(requests.length,requestCount+2);
    assert.doesNotMatch(JSON.stringify(requests.at(-1)),/data:image|pasted-image-question|pasted-image-private-reply/);
    console.log('Windows clipboard Ctrl+V: plain text, mixed text/image, preview, cancel, exact one-image send and private turn passed.');
  }finally{await clipboard.clear();}
};
