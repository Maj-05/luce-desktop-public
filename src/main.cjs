'use strict';
const {app,BrowserWindow,screen,nativeImage,globalShortcut,ipcMain,dialog,safeStorage,session}=require('electron');
const fs=require('node:fs/promises');
const {inspect:inspectPet,petStore}=require('./core/pet-store.cjs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {randomUUID}=require('node:crypto');
const {PERSONA_LIMIT,checkedPersona,DEFAULT,normalize,binding,endpoint,draftKey}=require('./core/settings.cjs');
const {captureRegion}=require('./core/region.cjs');
const {memoryStore}=require('./core/memory.cjs');
const {chatShortcut}=require('./core/chat-shortcut.cjs');
let shortcutWarning='', chatReady=false, chatRequested=false;
const shortcut=chatShortcut(globalShortcut,()=>{
  if(!window || window.isDestroyed() || picking || !window.isEnabled())return;
  if(!chatReady){chatRequested=true;return;}
  focus(window);
  window.webContents.send('luce:show-chat');
});
const {readPdf,inspectPdf,validateRange}=require('./core/pdf.cjs');
let chatAbort,captureAbort,pdfAbort,pdfDraft;
function discardPdf() {
  pdfAbort?.abort();
  pdfDraft=null;
}
const {ask}=require('./core/adapters.cjs');
const {readBoundedFile,pasteDimensions,pastedImage,extensions,readSelectedFiles,supportsAttachments,unsupported}=require('./core/attachments.cjs');
const {defs,makeRunner}=require('./core/tools.cjs');
const page=path.join(__dirname,'ui','index.html');
const settingsPage=path.join(__dirname,'ui','settings.html');
const {authorized,fit}=require('./core/local-window.cjs');
const icon=path.join(__dirname,'ui','luce.ico');
const url=pathToFileURL(page).href;
const settingsUrl=pathToFileURL(settingsPage).href;
const preferences=preload=>({preload:path.join(__dirname,preload),contextIsolation:true,sandbox:true,nodeIntegration:false,devTools:false});
let settingsWindow, probe, openSettingsAtStartup=process.argv.includes('--settings');
let window, settings={...DEFAULT}, key='', persisted=null, pending=false, saving=false, picking=false, staged=null, conversation=[], ticker;
function directory(){return app.getPath('userData');}
function secure(){
  try {return safeStorage.isEncryptionAvailable() && (process.platform!=='linux'||safeStorage.getSelectedStorageBackend()!=='basic_text');}
  catch{return false;}
}
async function encrypt(value){
  return (safeStorage.encryptStringAsync ? await safeStorage.encryptStringAsync(value) : safeStorage.encryptString(value)).toString('base64');
}
async function decrypt(value){
  const data=Buffer.from(value,'base64');
  const invalid=()=>new Error('无法读取已保存的 API Key，请重新输入。');
  function checkedKey(result){
    if(typeof result!=='string'||!result.length||result.trim()!==result||
      result.length>4096||/[\r\n]/.test(result))throw invalid();
    return result;
  }
  if(!safeStorage.decryptStringAsync)return checkedKey(safeStorage.decryptString(data));
  // Electron 45 returns an object, not the plaintext string itself.
  async function read(){
    const decoded=await safeStorage.decryptStringAsync(data);
    if(!decoded||typeof decoded.shouldReEncrypt!=='boolean')throw invalid();
    return {result:checkedKey(decoded.result),shouldReEncrypt:decoded.shouldReEncrypt};
  }
  const decoded=await read();
  // The async contract requests a second read after a storage-key rotation.
  return decoded.shouldReEncrypt?(await read()).result:decoded.result;
}
let positionStore,positionWarning='';
function updatePosition(){
  try{
    if(settings.rememberPosition)positionStore.remember(window);
    else positionStore.clear();
    positionWarning='';
  }catch{
    positionWarning=settings.rememberPosition?'设置已保存，但未能记录位置。请检查本机写入权限。':'位置记忆已关闭，但未能删除本机坐标文件。请检查写入权限。';
  }
}
// Kept outside model settings and the pet window's public configuration.
let pausedPersona=null, previousPersona=null, hasSavedSettings=false, settingsRecovery=false;
async function load(){
  try{
    const data=JSON.parse(await fs.readFile(path.join(directory(),'settings.json'),'utf8'));
    const old=data.settings;
    try{
      if(old?.protocol!=='demo'&&(typeof old?.model!=='string'||typeof old?.baseUrl!=='string'))
        throw Error('连接字段无效');
      settings=normalize(old,{loading:true});
    }catch{
      // Salvage local preferences only. Never reuse an invalid endpoint or its secret.
      settingsRecovery=true;
      settings=normalize({...DEFAULT,alwaysOnTop:old?.alwaysOnTop,followCursor:old?.followCursor,
        reduceMotion:old?.reduceMotion,rememberPosition:old?.rememberPosition,sendKey:old?.sendKey,chatFontSize:old?.chatFontSize,
        persona:typeof old?.persona==='string'?old.persona:DEFAULT.persona},{loading:true});
    }
    hasSavedSettings=true;
    if(typeof data.previousPersona==='string'){
      try{previousPersona=checkedPersona(data.previousPersona);}
      catch{/* Ignore a damaged backup without discarding active settings. */}
    }
    // Check the original length before CRLF conversion. Never activate an old suffix.
    const raw=typeof old?.persona==='string'?old.persona:settings.persona;
    try{checkedPersona(raw);}
    catch{
      pausedPersona=raw;
      settings.persona='';
    }
    if(!settingsRecovery&&data.secret?.binding===binding(settings)&&typeof data.secret.data==='string'&&secure()){
      try{key=await decrypt(data.secret.data);persisted=data.secret;}catch{/* require re-entry */}
    }
  }catch(err){
    settingsRecovery=err.code!=='ENOENT';
    settings={...DEFAULT};
  }
}
let targetRevision=0;
function publicConfig(){return {activeShortcut:shortcut.active,settingsRecovery,appVersion:require('../package.json').version,targetRevision,personaPaused:pausedPersona!==null,personaLimit:PERSONA_LIMIT,settings:{...settings},shortcutWarning,hasKey:Boolean(key),savedKey:Boolean(persisted),secureStorage:secure()};}
function allow(channel,fn,fromSettings=false){
  ipcMain.handle(channel,async(event,...args)=>{
    const target=fromSettings?settingsWindow:window;
    if(!authorized(event,target,fromSettings?settingsUrl:url))throw new Error('此窗口无权使用该操作。');
    return fn(...args);
  });
}
function showState(state){if(window&&!window.isDestroyed()) window.webContents.send('luce:state',state);}
let skins,native,buddy,windowDragFinished;
function register(){
  // The renderer supplies only IDs for pairs still on screen, never arbitrary file contents.
  const plainTurns=new Map();
  const {collection,target,archive,modelSnapshot,personaSnapshot}=require('./core/collection.cjs');
  const books=collection(directory(),async text=>{
    if(!secure())throw Error('系统安全存储不可用，无法保存。');
    return encrypt(text);
  },async data=>{
    if(!secure())throw Error();
    const bytes=Buffer.from(data,'base64');
    return safeStorage.decryptStringAsync?(await safeStorage.decryptStringAsync(bytes)).result:safeStorage.decryptString(bytes);
  });
  function notice(text){window?.webContents.send('luce:notice',text);}
  native=require('./core/windows-companion.cjs').nativeTools(()=>window,notice);
  buddy=require('./core/companion.cjs').companion(directory(),text=>{
    notice(text);
    if(!native.muted()){
      showState('jumping');
      const {Notification}=require('electron');
      if(Notification?.isSupported())new Notification({title:'Luce',body:text,silent:true}).show();
    }
  });
  const ready=buddy.load();
  allow('luce:buddy',async(action,arg)=>{
    await ready;
    if(action==='status')return buddy.status();
    if(action==='start')return buddy.start(arg.minutes,arg.name,arg.focus);
    if(action==='pause')return buddy.pause();
    if(action==='resume')return buddy.resume();
    if(action==='stop')return buddy.stop();
    if(action==='greet')return buddy.greet();
    if(action==='listen')return native.listen();
    if(action==='release')return native.release();
    if(action==='cancel')return native.cancel();
    if(action==='read'&&plainTurns.has(arg))return native.read(plainTurns.get(arg).answer);
    throw Error('请先完成一轮普通文字聊天。');
  });
  allow('settings:profiles',async(kind,action,id,includeKey)=>{
    if(!['persona','model'].includes(kind))throw Error('无效分类。');
    if(action==='add'){
      const item=kind==='persona'?personaSnapshot(settings.persona):
        modelSnapshot(settings,includeKey===true&&persisted?key:'');
      return books(kind,action,id,item);
    }
    const item=await books(kind,action,id);
    if(kind==='model'&&action==='get'){
      const {protocol,baseUrl,model}=item;
      return {protocol,baseUrl,model,hasKey:!!item.key};
    }
    return item;
  },true);
  async function selectedKey(v,next){
    if(!v.modelProfile||v.key||v.clearKey)return draftKey(v,next,settings,key);
    const item=await books('model','get',v.modelProfile);
    if(target(item)!==target(next))throw Error('方案目标已变，请重新载入方案。');
    return draftKey({key:item.key},next,next,'');
  }
  allow('luce:archive',async(action,id,ids)=>{
    if(action==='list'||action==='delete')return books('chat',action,id);
    if(pending||picking||saving||staged||pdfDraft)throw Error('请先完成当前操作并移除待发送附件。');
    picking=true;
    try{
      if(action==='add')return await books('chat','add',id,archive(settings,ids,plainTurns));
      if(action!=='restore')throw Error('无效操作。');
      const item=await books('chat','get',id);
      if(item.target!==target(settings))throw Error('请先切回存档时的接口和模型。');
      const answer=await dialog.showMessageBox(window,{
        type:'question',buttons:['继续此会话','取消'],defaultId:1,cancelId:1,noLink:true,
        message:'替换当前聊天？未存档的消息将清除，输入草稿保留。',
        detail:'恢复 '+item.pairs.length+' 轮普通问答。后续发送可带上这些内容。\n'+item.pairs[0].question.slice(0,100)
      });
      if(answer.response!==0)return null;
      conversation=[];plainTurns.clear();
      const rows=item.pairs.map(({question,answer})=>{
        const exportId=randomUUID();
        conversation.push({role:'user',content:question},{role:'assistant',content:answer});
        plainTurns.set(exportId,{question,answer});
        return {question,answer,exportId};
      });
      return {rows,targetRevision};
    }finally{picking=false;}
  });

  allow('luce:export-chat',async ids=>{
    if(pending||saving||picking)throw Error('请等当前操作完成。');
    if(!Array.isArray(ids)||!ids.length||ids.length>30||new Set(ids).size!==ids.length||
       !ids.every(id=>plainTurns.has(id)))throw Error('没有可导出的完整普通问答。');
    const owner=window;
    picking=true;
    try{
      const choice=await dialog.showSaveDialog(owner,{
        title:'仅导出当前完整普通问答（跳过附件、记忆、工具和未确认完成的回复）',
        defaultPath:'Luce-chat.txt',filters:[{name:'UTF-8 纯文本',extensions:['txt']}]
      });
      if(choice.canceled||!choice.filePath||owner!==window)return false;
      if(path.extname(choice.filePath).toLowerCase()!=='.txt')throw Error('请选择 .txt 文件名。');
      const text=ids.map(id=>{const pair=plainTurns.get(id);return '我：'+pair.question+'\nLuce：'+pair.answer;}).join('\n\n')+'\n';
      try{
        await fs.writeFile(choice.filePath,text,{encoding:'utf8',flag:'wx',mode:0o600});
      }catch(err){
        if(err.code==='EEXIST')throw Error('文件已存在，请换一个新文件名。');
        throw Error('聊天导出失败，请检查保存位置。');
      }
      return true;
    }finally{picking=false;}
  });
  let skinBusy=false;
  const publishSkin=()=>window?.webContents.send('luce:skin-changed',skins.current());
  function skinAction(fn){
    return async(...args)=>{
      if(skinBusy)throw Error('请等待桌宠操作完成。');
      const owner=settingsWindow;
      skinBusy=true;
      try{return await fn(owner,...args);}catch(e){
        if(e.code)throw Error('本机文件无法读取或保存，请检查文件和目录权限。');
        throw e;
      }finally{skinBusy=false;}
    };
  }
  allow('luce:skin-get',()=>skins.current());
  allow('settings:skin-get',()=>skins.current(),true);
  allow('settings:skin-pick',skinAction(async owner=>{
    const choice=await dialog.showOpenDialog(owner,{title:'选择自绘桌宠透明 PNG',properties:['openFile'],filters:[{name:'PNG 图集',extensions:['png']}]});
    if(choice.canceled||choice.filePaths.length!==1)return null;
    const pet=await inspectPet(choice.filePaths[0]);
    if(owner!==settingsWindow)return null;
    return skins.stage(pet);
  }),true);
  allow('settings:skin-apply',skinAction(async(_owner,id)=>{await skins.apply(id);publishSkin();}),true);
  allow('settings:skin-restore',skinAction(async()=>{await skins.restore();publishSkin();}),true);
  allow('settings:skin-backup',skinAction(async owner=>{
    const bytes=skins.appliedPng();
    if(!bytes)throw Error('请先应用自绘桌宠。');
    const pick=await dialog.showSaveDialog(owner,{
      title:'备份已应用的自绘桌宠（不含待应用预览）',
      defaultPath:'my-pet.png',filters:[{name:'PNG 图集',extensions:['png']}]
    });
    if(pick.canceled||!pick.filePath||owner!==settingsWindow)return false;
    if(path.extname(pick.filePath).toLowerCase()!=='.png'||/^(?:\\\\|\/\/)/.test(pick.filePath))
      throw Error('请选择本机的 .png 文件名。');
    try{await fs.writeFile(pick.filePath,bytes,{flag:'wx',mode:0o600});}
    catch(err){
      if(err.code==='EEXIST')throw Error('文件已存在，请换一个新文件名。');
      throw Error('备份失败，请检查保存位置。');
    }
    return true;
  }),true);
  allow('settings:skin-template',skinAction(async owner=>{
    const pick=await dialog.showSaveDialog(owner,{title:'保存透明空白模板',defaultPath:'pet-template.png',filters:[{name:'PNG',extensions:['png']}]});
    if(pick.canceled||!pick.filePath||owner!==settingsWindow)return false;
    if(path.extname(pick.filePath).toLowerCase()!=='.png')throw Error('模板文件名需要以 .png 结尾。');
    await fs.copyFile(path.join(__dirname,'../assets/pet-template.png'),pick.filePath);
    return true;
  }),true);
  const memories=memoryStore(directory());
  allow('luce:get',publicConfig);
  allow('luce:memories',()=>memories.read());
  allow('luce:memory-change',(action,value)=>{
    if(pending)throw Error('请先停止回复。');
    if(action==='enable')return memories.enable(value);
    if(action==='remember')return memories.remember(value,key);
    if(action==='forget')return memories.forget(value);
    throw Error('无效的记忆操作。');
  });
  allow('luce:stop',()=>chatAbort?.abort());
  allow('luce:capture',async()=>{
    if(pending||picking||saving)throw Error('请等当前操作完成。');
    if(!supportsAttachments(settings.protocol))throw Error(unsupported);
    picking=true;captureAbort=new AbortController();
    const w=window;
    try{
      w.hide();
      const shot=await captureRegion(captureAbort.signal);
      if(!shot)return null;
      staged={id:randomUUID(),files:[shot]};
      return {id:staged.id,endpoint:endpoint(settings),model:settings.model,preview:'data:image/png;base64,'+shot.data,
        files:[{name:shot.name,size:shot.size,kind:'image'}]};
    }finally{picking=false;captureAbort=null;if(!w.isDestroyed())w.show();}
  });
  allow('luce:pdf-pick',async()=>{
    if(pending||saving||picking)throw Error('请等当前操作完成。');
    if(!supportsAttachments(settings.protocol))throw Error(unsupported);
    discardPdf();
    const controller=new AbortController();
    pdfAbort=controller;picking=true;
    try{
      const selection=await dialog.showOpenDialog(window,{
        title:'选择一本 PDF 并指定页码',properties:['openFile'],filters:[{name:'PDF 文档',extensions:['pdf']}]
      });
      if(selection.canceled||controller.signal.aborted)return null;
      if(selection.filePaths.length!==1)throw Error('每次请选择一份 PDF。');
      const {bytes,name}=await readPdf(selection.filePaths[0]);
      const {pages}=await inspectPdf(bytes,null,controller.signal);
      controller.signal.throwIfAborted();
      const id=randomUUID();
      pdfDraft={id,name,bytes,pages};
      return {id,name,pages};
    }finally{picking=false;pdfAbort=null;}
  });
  allow('luce:pdf-cancel',discardPdf);
  allow('luce:pdf-extract',async(id,first,last)=>{
    if(pending||saving||picking)throw Error('请等当前操作完成。');
    const draft=pdfDraft;
    if(!draft||draft.id!==id)throw Error('PDF 选择已失效，请重新选择。');
    const range=validateRange(first,last);
    if(last>draft.pages)throw Error('页码超过文档总页数。');
    const controller=new AbortController();
    pdfAbort=controller;picking=true;
    try{
      const {text}=await inspectPdf(draft.bytes,range,controller.signal);
      controller.signal.throwIfAborted();
      const name=draft.name+'（第 '+first+'–'+last+' 页）';
      const size=Buffer.byteLength(text);
      staged={id:randomUUID(),files:[{kind:'text',name,size,text}]};
      pdfDraft=null;
      return {id:staged.id,files:[{kind:'text',name,size}],pdfText:text,
        endpoint:endpoint(settings),model:settings.model};
    }finally{picking=false;pdfAbort=null;}
  });
  allow('luce:open-settings',openSettings);
  let importingPersona=false;
  allow('settings:import-persona',async()=>{
    if(importingPersona)throw Error('请等待上一次导入完成。');
    const owner=settingsWindow;
    importingPersona=true;
    try{
      const choice=await dialog.showOpenDialog(owner,{
        title:'选择本机人设 TXT 文件',properties:['openFile'],
        filters:[{name:'UTF-8 纯文本',extensions:['txt']}]
      }).catch(()=>{throw Error('无法打开文件选择窗口。');});
      if(choice.canceled||owner!==settingsWindow)return null;
      const [file]=choice.filePaths;
      if(choice.filePaths.length!==1||path.extname(file).toLowerCase()!=='.txt'||/^(?:\\\\|\/\/)/.test(file)){
        throw Error('请选择一份本机 TXT 文件。');
      }
      const bytes=await readBoundedFile(file,'人设 TXT',24*1024,'文件超过 24 KiB，请精简后重试。');
      if(owner!==settingsWindow)return null;
      let text;
      try{
        const {TextDecoder}=require('node:util');
        text=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\r\n?/g,'\n');
      }catch{throw Error('请将人设文件另存为 UTF-8 编码的 TXT。');}
      checkedPersona(text,{file:true});
      return text;
    }finally{importingPersona=false;}
  },true);
  let exportingPersona=false;
  async function writePersona(text,backup=false){
    if(exportingPersona)throw Error('请等待上一次导出完成。');
    if(!backup)checkedPersona(text,{file:true});
    const owner=settingsWindow;
    exportingPersona=true;
    try{
      const choice=await dialog.showSaveDialog(owner,{
        title:backup?'备份本机旧人设原文':'仅导出当前人设到新文件',defaultPath:backup?'Luce-persona-backup.txt':'Luce-persona.txt',
        filters:[{name:'UTF-8 纯文本',extensions:['txt']}]
      });
      if(choice.canceled||!choice.filePath||owner!==settingsWindow)return false;
      if(path.extname(choice.filePath).toLowerCase()!=='.txt')throw Error('请选择 .txt 文件名。');
      try{
        await fs.writeFile(choice.filePath,text,{encoding:'utf8',flag:'wx',mode:0o600});
      }catch(err){
        if(err.code==='EEXIST')throw Error('文件已存在，请换一个新文件名。');
        throw Error('人设导出失败，请检查保存位置和写入权限。');
      }
      return true;
    }finally{exportingPersona=false;}
  }
  allow('settings:export-persona',text=>writePersona(text),true);
  allow('settings:backup-persona',()=>{
    if(pausedPersona===null||!pausedPersona.isWellFormed())throw Error('无法将旧人设无损保存为 UTF-8。');
    return writePersona(pausedPersona,true);
  },true);
  allow('settings:get',()=>({...publicConfig(),pausedPersona,previousPersona}),true);
  allow('settings:close',(quit)=>{
    settingsWindow.destroy();
    if(quit===true)app.quit();
  },true);
  allow('settings:test',async v=>{
    if(probe)throw new Error('连接测试正在进行。');
    const next=normalize({...v,persona:'',shortcutEnabled:false});
    if(next.protocol==='demo')return {offline:true};
    const proposed=await selectedKey(v,next);
    const controller=new AbortController();
    probe=controller;
    try{
      await ask({settings:{...next,persona:'',tools:false},key:proposed,
        probe:true,history:[{role:'user',content:'Reply with OK.'}],signal:controller.signal});
      return {offline:false};
    }finally{if(probe===controller)probe=null;}
  },true);
  allow('settings:save',async v=>{
    if(pending||saving||picking)throw new Error('请等当前操作完成后再保存设置。');
    saving=true;
    try {
      const next=normalize(v);
      const changed=binding(next)!==binding(settings)||next.model!==settings.model;
      const proposed=await selectedKey(v,next);
      const secret=v.remember===true&&proposed&&secure()?{binding:binding(next),data:await encrypt(proposed)}:null;
      const file=path.join(directory(),'settings.json');
      await fs.mkdir(directory(),{recursive:true});
      // Leave the original on disk until a nonempty replacement is saved.
      if(pausedPersona!==null&&!next.persona.trim())next.persona='';
      const stored=pausedPersona!==null&&!next.persona?{...next,persona:pausedPersona}:next;
      // Rotate only on a real edit. An empty string is a valid prior version.
      const rotate=hasSavedSettings&&pausedPersona===null&&next.persona!==settings.persona;
      const previous=v.deletePreviousPersona===true?null:rotate?settings.persona:previousPersona;
      const record={settings:stored,secret};
      if(previous!==null)record.previousPersona=previous;
      try{
        await shortcut.apply(next,async()=>{
          await fs.writeFile(file+'.next',JSON.stringify(record),{mode:0o600});
          await fs.rename(file+'.next',file);
        });
      }catch(err){
        if(err.code==='SHORTCUT_CONFLICT' && settings.shortcutEnabled && !shortcut.active){
          shortcutWarning=err.message;
          window?.webContents.send('luce:config-changed',publicConfig());
        }
        throw err;
      }
      settingsRecovery=false;
      shortcutWarning='';
      previousPersona=previous;
      hasSavedSettings=true;
      if(next.persona)pausedPersona=null;
      const positionChanged=next.rememberPosition!==settings.rememberPosition;
      settings=next;key=proposed;persisted=secret;
      if(positionChanged||positionWarning)updatePosition();
      if(changed){native.cancel();targetRevision++;conversation=[];plainTurns.clear();staged=null;discardPdf();}
      window?.setAlwaysOnTop(next.alwaysOnTop);
      native.quiet(next.gameQuiet);
      const config={...publicConfig(),clearedChat:changed};
      window?.webContents.send('luce:config-changed',config);
      return {...config,pausedPersona,previousPersona,positionWarning};
    }finally{saving=false;}
  },true);
  let compact=null;
  allow('luce:layout',(opened)=>{
    if(![true,false,'wide'].includes(opened))return;
    const current=window.getBounds();
    if(opened&&!compact)compact=current;
    const anchor=opened?current:(compact||current);
    const area=screen.getDisplayMatching(anchor).workArea;
    const size=opened==='wide'?{width:1040,height:790}:opened?{width:680,height:590}:{width:236,height:276};
    window.setBounds(fit(anchor,area,size),false);
    if(!opened)compact=null;
    return true;
  });
  windowDragFinished=()=>{compact=null;};
  allow('luce:minimize',()=>window.minimize());
  allow('luce:quit',()=>app.quit());
  allow('luce:reset',async hasVisibleTurns=>{
    if(pending||saving||picking||pdfDraft)throw new Error('请等当前操作完成。');
    // Some turns (attachments and interrupted replies) only exist in the renderer.
    if(hasVisibleTurns===true||conversation.length||staged){
      picking=true;
      try{
        const result=await dialog.showMessageBox(window,{
          type:'question',title:'Luce',message:'清空当前会话？',
          detail:'将清除当前会话的消息和临时附件。输入草稿会保留，原文件、记忆和设置不受影响。',
          buttons:['清空','取消'],defaultId:1,cancelId:1,noLink:true
        });
        if(result.response!==0)return false;
      }finally{picking=false;}
    }
    conversation=[];plainTurns.clear();staged=null;discardPdf();return true;
  });
  function pasteTarget(){
    if(pending||saving||picking||pdfDraft)throw Error('请等当前操作完成后再添加图片。');
    if(staged)throw Error('已选有附件。请先移除，再添加图片。');
    if(!supportsAttachments(settings.protocol))throw Error(unsupported);
    return JSON.stringify([binding(settings),settings.model]);
  }
  allow('luce:check-paste',(mediaType,bytes)=>{
    const target=pasteTarget();
    pasteDimensions(mediaType,bytes);
    return target;
  });
  allow('luce:stage-paste',(bytes,target)=>{
    if(target!==pasteTarget())throw Error('目标 API 或模型已变更，请重新添加图片。');
    const file=pastedImage(bytes,nativeImage);
    staged={id:randomUUID(),files:[file],pasted:true};
    return {id:staged.id,files:[{kind:file.kind,name:file.name,size:file.size}],
      preview:'data:image/png;base64,'+file.data,endpoint:endpoint(settings),model:settings.model};
  });
  allow('luce:discard-paste',id=>{
    if(staged?.pasted&&staged.id===id)staged=null;
  });
  allow('luce:pick-attachments',async()=>{
    if(pending||saving||picking)throw new Error('请等当前操作完成。');
    if(!supportsAttachments(settings.protocol))throw new Error(unsupported);
    picking=true;
    try{
      const selection=await dialog.showOpenDialog(window,{
        title:'选择图片、文本或一份 Word 文档',
        properties:['openFile','multiSelections'],
        filters:[{name:'图片、UTF-8 文本及 DOCX',extensions:[...extensions,'docx']}]
      });
      if(selection.canceled)return null;
      if(selection.filePaths.some(file=>path.extname(file).toLowerCase()==='.docx')){
        staged=null;
        const [file]=selection.filePaths;
        if(selection.filePaths.length!==1 || /^(?:\\\\|\/\/)/.test(file))throw Error('请选择一份本机 DOCX 文件。');
        const bytes=await readBoundedFile(file,'Word 文档',2*1024*1024);
        const reader=app.isPackaged?path.join(process.resourcesPath,'docx'):path.join(__dirname,'../experiments/docx-node');
        const {text,hasTable}=await require(reader).previewDetails(bytes);
        const name='Word 正文',size=Buffer.byteLength(text);
        staged={id:randomUUID(),docx:true,files:[{kind:'text',name,size,text}]};
        return {id:staged.id,docx:true,hasTable,documentText:text,files:[{kind:'text',name,size}],endpoint:endpoint(settings),model:settings.model};
      }
      const files=await readSelectedFiles(selection.filePaths);
      const result={id:randomUUID(),endpoint:endpoint(settings),model:settings.model};
      if(files.length===1&&files[0].kind==='image'){
        const {mediaType,data}=files[0];
        // Keep existing file eligibility separate from the stricter inline preview limit.
        try{
          pasteDimensions(mediaType,Buffer.from(data,'base64'));
          result.preview='data:'+mediaType+';base64,'+data;
        }catch{result.previewUnavailable=true;}
      }
      staged={id:result.id,files};
      return {...result,
        files:files.map(({name,size,kind})=>({name,size,kind}))};
    }finally{picking=false;}
  });
  allow('luce:clear-attachments',id=>{
    if(pending||saving||picking)throw new Error('请等当前操作完成。');
    if(staged?.id===id)staged=null;
  });
  allow('luce:chat',async (message,id,options={})=>{
    if(pending||saving||picking)throw new Error('请等当前操作完成。');
    if(options.targetRevision!==undefined&&options.targetRevision!==targetRevision)
      throw Error('发送目标已变，请核对后重新发送。');
    checkedPersona(settings.persona);
    if(typeof message!=='string'||!message.trim()||message.length>6000)throw new Error('消息必须为 1 至 6000 字符。');
    if(id!==undefined && (typeof id!=='string'||staged?.id!==id))throw new Error('附件选择已失效，请重新选择。');
    const attachments=id===undefined?[]:[...staged.files];
    const controller=new AbortController();chatAbort=controller;
    pending=true;
    try{
      // The pending lock keeps this one consent bound to this exact request.
      if(options.retainedDraft===true){
        const result=await dialog.showMessageBox(window,{
          type:'question',title:'确认草稿发送目标',message:'发送目标已变，之前的对话不会随这条消息发送。',
          detail:'要把保留的草稿发送到当前设置的目标吗？取消后可以在设置中核对目标。',
          buttons:['发送到当前目标','取消'],defaultId:1,cancelId:1,noLink:true,signal:controller.signal
        });
        controller.signal.throwIfAborted();
        if(result.response!==0)return {cancelled:true};
      }
      if(id!==undefined && staged?.docx && options.memoryId)throw Error('发送 Word 正文时请取消本轮记忆。');
      if(options.memoryId){
        const data=await memories.read();
        const entry=data.enabled&&data.items.find(item=>item.id===options.memoryId);
        if(!entry)throw Error('所选记忆已关闭或删除。');
        attachments.push({kind:'text',name:'本轮选用的记忆',text:entry.text});
      }
      if(attachments.length){
        if(!supportsAttachments(settings.protocol))throw new Error(unsupported);
        showState('waiting');
        const result=await dialog.showMessageBox(window,{
          type:'question',buttons:['发送','取消'],defaultId:1,cancelId:1,noLink:true,
          title:'发送 Luce 附件',message:'将以下附件发送到当前模型？',
          signal:controller.signal,detail:[endpoint(settings),settings.model,...attachments.map(file=>'• '+file.name+((file.name==='本轮选用的记忆'||(id!==undefined&&staged?.docx))?'：'+file.text:''))].join('\n')
        });
        controller.signal.throwIfAborted();
        if(result.response!==0){showState('idle');return {cancelled:true};}
        if(id!==undefined)staged=null;
      }
      showState('running');
      controller.signal.throwIfAborted();
      const history=[...(options.withHistory===false?[]:conversation.slice(-16)),{role:'user',content:message.trim()}];
      const tools=!attachments.length&&settings.tools&&settings.protocol!=='json'?defs:[];
      const runTool=makeRunner({dir:directory(),approve:async(d,args)=>{
        showState('waiting');
        const askNote=d.name==='list_notes'&&settings.protocol!=='demo'?'最近 12 条 Luce 笔记会发送到当前配置的模型。':'';
        const detail=[d.description,args.text?'笔记内容：'+args.text:'',askNote].filter(Boolean).join('\n\n');
        const result=await dialog.showMessageBox(window,{signal:controller.signal,type:'question',buttons:['允许一次','拒绝'],defaultId:1,cancelId:1,noLink:true,title:'Luce 工具请求',message:d.name,detail});
        showState('running');
        return !controller.signal.aborted&&result.response===0;
      }});
      let complete=false;
      const text=await ask({settings,key,history,attachments,tools,runTool,signal:controller.signal,
        onPlainComplete:()=>{complete=true;},
        onDelta:delta=>{if(!controller.signal.aborted)window?.webContents.send('luce:delta',delta);}});
      controller.signal.throwIfAborted();
      // Replies may quote attachments, so exclude the entire turn from future requests.
      if(!attachments.length)conversation=[...history,{role:'assistant',content:text}];
      showState('waving');
      if(complete&&!attachments.length&&message.isWellFormed()&&text.isWellFormed()){
        const exportId=randomUUID();
        plainTurns.set(exportId,{question:message.trim(),answer:text});
        if(plainTurns.size>30)plainTurns.delete(plainTurns.keys().next().value);
        return {text,exportId};
      }
      return {text};
    }catch(e){if(controller.signal.aborted){if(staged?.id===id)staged=null;showState('idle');return {stopped:true};}showState('failed');throw e;}
    finally{chatAbort=null;pending=false;}
  });
}
function restrict(w){
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  w.webContents.on('will-navigate',e=>e.preventDefault());
  w.webContents.on('will-attach-webview',e=>e.preventDefault());
}
function focus(w){
  if(w===window)native?.reveal();
  if(w.isMinimized())w.restore();
  w.show();w.focus();
}
function openSettings(){
  if(settingsWindow){
    focus(settingsWindow);
    if(settingsRecovery)settingsWindow.webContents.send('settings:focus-connection');
    return;
  }
  const area=screen.getDisplayMatching(window.getBounds()).workArea;
  const w=new BrowserWindow({
    icon,frame:true,transparent:false,resizable:true,
    x:area.x+Math.max(0,Math.floor((area.width-840)/2)),y:area.y+Math.max(0,Math.floor((area.height-780)/2)),
    title:'Luce 设置',width:Math.min(840,area.width),height:Math.min(780,area.height),
    minWidth:Math.min(450,area.width),minHeight:Math.min(390,area.height),
    backgroundColor:'#e8e5e1',show:false,autoHideMenuBar:true,webPreferences:preferences('settings-preload.cjs')
  });
  settingsWindow=w;
  restrict(w);
  w.setMenu(null);
  w.once('ready-to-show',()=>focus(w));
  w.on('close',event=>{
    event.preventDefault();
    w.webContents.send('settings:request-close',false);
  });
  w.webContents.on('render-process-gone',()=>w.destroy());
  w.on('closed',()=>{
    probe?.abort();
    probe=null;
    settingsWindow=null;skins?.discard();
  });
  w.loadURL(settingsUrl);
}
async function open(){
  const size={width:236,height:276};
  positionStore=require('./core/pet-position.cjs').petPosition(directory());
  const saved=settings.rememberPosition?await positionStore.restore(screen,size):null;
  const area=screen.getPrimaryDisplay().workArea;
  window=new BrowserWindow({
    ...fit(saved||{x:area.x+area.width-260,y:area.y+area.height-296},
      saved?(screen.getAllDisplays().find(d=>saved.x>=d.workArea.x&&saved.x<d.workArea.x+d.workArea.width&&saved.y>=d.workArea.y&&saved.y<d.workArea.y+d.workArea.height)?.workArea||screen.getDisplayMatching({...saved,...size}).workArea):area,size),
    icon,transparent:true,backgroundColor:'#00000000',frame:false,alwaysOnTop:settings.alwaysOnTop,resizable:false,hasShadow:false,show:false,
    title:'Luce',webPreferences:preferences('preload.cjs')
  });
  restrict(window);
  require('./core/display-recovery.cjs').watchPetDisplays(window,screen,{
    platform:process.platform,
    onDragEnd(){windowDragFinished();if(settings.rememberPosition)updatePosition();}
  });
  window.once('ready-to-show',()=>{settingsWindow?window.showInactive():window.show();native.quiet(settings.gameQuiet);});
  window.on('closed',()=>{chatAbort?.abort();captureAbort?.abort();discardPdf();clearInterval(ticker);window=null;});
  window.webContents.once('did-finish-load',()=>{
    chatReady=true;
    if(chatRequested){chatRequested=false;focus(window);window.webContents.send('luce:show-chat');}
  });
  window.loadURL(url);
  ticker=setInterval(()=>{
    if(settings.reduceMotion||!settings.followCursor||!window||!window.isVisible()||window.isMinimized())return;
    const b=window.getContentBounds(), p=screen.getCursorScreenPoint();
    const x=p.x-(b.x+118),y=p.y-(b.y+125);
    const n=Math.hypot(x,y)<38?-1:Math.round((Math.atan2(x,-y)*180/Math.PI+360)/22.5)%16;
    window.webContents.send('luce:gaze',n);
  },110);
}
if (!app.requestSingleInstanceLock()) app.quit();
else{
  app.on('second-instance',(_event,argv)=>{
    if(argv.includes('--settings')){
      if(window)openSettings();
      else openSettingsAtStartup=true;
    }else if(window)focus(window);
  });
  app.on('will-quit',()=>{native?.close();discardPdf();shortcut.close();});
  app.on('before-quit',event=>{
    if(!settingsWindow)return;
    event.preventDefault();
    focus(settingsWindow);
    settingsWindow.webContents.send('settings:request-close',true);
  });
  app.whenReady().then(async()=>{
    session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    session.defaultSession.setPermissionCheckHandler(()=>false);
    if(process.platform==='win32')app.setAppUserModelId?.('app.luce.desktop');
    await load();
    try{await shortcut.apply(settings);}
    catch(err){shortcutWarning=err.message;}
    skins=petStore(directory());await skins.load();
    register();await open();
    if(openSettingsAtStartup)openSettings();
  });
}
app.on('window-all-closed',()=>app.quit());
