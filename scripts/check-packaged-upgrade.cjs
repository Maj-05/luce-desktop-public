'use strict';
// Both invocations load an extracted portable application's real main/preload/UI.
const {app,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');

const [mode,resourceDir,profile,baseUrl]=process.argv.slice(-4);
assert.ok(['seed','verify'].includes(mode) && path.isAbsolute(resourceDir) && path.isAbsolute(profile));
assert.match(baseUrl,/^http:\/\/127\.0\.0\.1:\d+\/v1$/);
app.setPath('userData',profile);
const key='synthetic-upgrade-key';
const model='upgrade-fixture-model';
const persona='Synthetic upgrade persona';
const cfg={protocol:'chat',baseUrl,model,persona,tools:false,alwaysOnTop:false,followCursor:false,shortcutEnabled:false};
const settingsFile=path.join(profile,'settings.json');
const petFile=path.join(profile,'custom-pet.png');
const archive=path.join(resourceDir,'app.asar');
const pixel="Array.from(document.querySelector('#avatar').getContext('2d').getImageData(96,180,1,1).data).join(',')";

async function until(fn,label){
  for(let tries=0;tries<150;tries++){
    if(await fn())return;
    await delay(100);
  }
  throw Error(label);
}

async function check(){
  let pet, settings;
  await until(()=>{
    pet=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/index.html'));
    return Boolean(pet);
  },'Pet window did not load');
  const run=js=>pet.webContents.executeJavaScript(js);
  await until(()=>run("Boolean(document.querySelector('#settings-toggle'))"),'Pet controls did not load');
  await run("document.querySelector('#settings-toggle').click()");
  await until(()=>{
    settings=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/settings.html'));
    return Boolean(settings);
  },'Settings window did not load');
  const edit=js=>settings.webContents.executeJavaScript(js);
  await until(()=>edit("document.querySelector('#connection-fields')?.disabled===false"),'Settings did not load');

  if(mode==='seed'){
    assert.equal(fs.existsSync(settingsFile),false);
    const saved=await edit('window.luceSettings.save('+JSON.stringify({...cfg,key,remember:true})+')');
    assert.ok(saved.savedKey,'Windows secure storage did not save the synthetic key');
    assert.doesNotMatch(fs.readFileSync(settingsFile,'utf8'),new RegExp(key));
    const {WIDTH,HEIGHT,encode}=require(path.join(archive,'src/core/pet-png.cjs'));
    const selected=path.join(profile,'selected-fixture.png');
    const rows=Buffer.alloc((WIDTH*4+1)*HEIGHT);
    rows.set([17,83,151,255],180*(WIDTH*4+1)+1+96*4);
    fs.writeFileSync(selected,encode(rows));
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[selected]});
    const choice=await edit('window.luceSettings.pickSkin()');
    await edit('window.luceSettings.applySkin('+JSON.stringify(choice.id)+')');
    assert.ok(fs.existsSync(petFile));
    fs.unlinkSync(selected);
  }else{
    const saved=await edit('window.luceSettings.config()');
    for(const [name,value] of Object.entries(cfg))assert.equal(saved.settings[name],value,name);
    assert.ok(saved.hasKey&&saved.savedKey,'Remembered synthetic key was not restored');
    const fields=await edit("({model:document.querySelector('#model').value,persona:document.querySelector('#persona').value,baseUrl:document.querySelector('#base-url').value,key:document.querySelector('#key').value,remember:document.querySelector('#remember').checked})");
    assert.deepEqual(fields,{model,persona,baseUrl,key:'',remember:true});
    assert.ok(await edit('window.luceSettings.skin()'),'Custom pet preview was not restored');
    await run("document.querySelector('#chat-toggle').click();document.querySelector('#message').value='upgrade check';document.querySelector('#send').click()");
    await until(()=>run("document.querySelector('#messages').textContent.includes('upgrade fixture reply')"),'Restored configuration did not complete loopback chat');
  }
  await until(()=>run(pixel+"==='17,83,151,255'"),'Custom pet pixel was not restored');
  console.log(mode==='seed'?'Old packaged app saved synthetic settings and pet.':'Replacement packaged app restored API, persona, secure key and pet.');
}
app.whenReady().then(check).then(()=>app.exit(0)).catch(err=>{console.error(err.message);app.exit(1);});
require(path.join(archive,'src/main.cjs'));
