'use strict';
const $=id=>document.getElementById(id);
const bridge=window.luceSettings;
const presets={
  openai:{protocol:'responses',baseUrl:'https://api.openai.com/v1'},
  anthropic:{protocol:'anthropic',baseUrl:'https://api.anthropic.com/v1'},
  ollama:{protocol:'chat',baseUrl:'http://127.0.0.1:11434/v1'}
};
function connectionHelp(preset,protocol){
  if(preset==='offline')return '无需 API Key。用内置示例回复体验聊天，不联网，也不调用本机模型。使用 Ollama 选「Ollama（本机）」，接入其他网关选「自定义 API」。';
  if(protocol==='json')return '填写网关的完整请求地址，远程须用 HTTPS。自定义 JSON 网关不支持附件。';
  const setup=preset==='ollama'
    ? '请先启动本机 Ollama，填写已安装的模型 ID。Luce 不会下载模型。服务无需鉴权时可留空 API Key。'
    : preset==='custom'
      ? '按网关说明选择 API 协议，填写 API 地址和模型 ID。远程须用 HTTPS。请核对下方的请求地址。'
      : '填写服务商提供的模型 ID 和 API Key。';
  return setup+' 发送图片或圈图需要视觉模型，接口也须支持图片输入。';
}
const form=$('settings-form'), discardDialog=$('discard-dialog');
let cfg, original='', saving=false, testing=false, quitAfterClose=false;

const jumpTargets=['preset','persona','skin-heading','reduce-motion','send-key'];
for(const id of jumpTargets){
  $('jump-'+id).onclick=()=>{
    const target=$(id);
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
  };
}

let modelProfile='',frameTimes={};
function readDraft(){
  const offline=['offline','recovery'].includes($('preset').value);
  return {
    protocol:offline?'demo':$('protocol').value,baseUrl:offline?'':$('base-url').value.trim(),
    model:offline?'':$('model').value.trim(),key:offline?'':$('key').value,
    remember:!offline&&$('remember').checked,clearKey:!offline&&$('clear-key').checked,
    modelProfile,frameTimes:{...frameTimes},gameQuiet:$('game-quiet').checked,
    chatFontSize:Number($('chat-font-size').value),
    sendKey:$('send-key').value,
    shortcutEnabled:$('shortcut-enabled').checked,chatShortcut:$('chat-shortcut').value,
    deletePreviousPersona:$('persona-delete-previous').checked,
    rememberPosition:$('remember-position').checked,
    persona:$('persona').value,alwaysOnTop:$('top').checked,followCursor:$('follow').checked,reduceMotion:$('reduce-motion').checked,tools:$('tools').checked
  };
}
function needsConnection(){return cfg?.settingsRecovery&&$('preset').value==='recovery';}
function dirty(){return Boolean(cfg)&&((cfg.settingsRecovery&&!needsConnection())||JSON.stringify(readDraft())!==original);}
function report(id,text='',type=''){
  const node=$(id);
  node.textContent=text;
  node.dataset.type=type;
  if(id==='test-status'){
    node.hidden=!text;
    invalidateSummary();
  }
}
function errorText(err){return String(err?.message??err).replace(/^.*?Error:\s*/,'').slice(0,300);}
function updatePersonaCount(){
  const text=$('persona').value;
  const limit=cfg?.personaLimit??6000;
  const remaining=limit-text.length;
  const invalid=!text.isWellFormed()||text.includes('\0');
  const count=text.length+' / '+limit;
  const hint=remaining<0?'超出 '+(-remaining)+'，请精简后再保存或导出':
    invalid?'含无效字符，请修正后再保存或导出':'剩余 '+remaining;
  report('persona-count',count+'　'+hint,remaining<0||invalid?'error':'');
  return remaining>=0&&!invalid;
}
function refresh(){
  const draft=readDraft(), offline=draft.protocol==='demo';
  const sameAddress=cfg?.settings.protocol===draft.protocol&&cfg.settings.baseUrl===draft.baseUrl.replace(/\/+$/,'');
  let destination = '';
  if (!offline) {
    try { destination = window.luceEndpoint(draft); }
    catch { /* The address can be incomplete while the user edits it. */ }
  }
  $('destination').textContent = offline ? '' : destination
    ? '请求地址：' + destination + '　模型：' + (draft.model || '尚未填写')
    : '请填写有效地址以查看请求目标。';
  $('test').disabled = !destination || !draft.model;
  $('remote-fields').hidden=offline;
  $('preset-help').textContent=connectionHelp($('preset').value,draft.protocol);
  const busy=!cfg||saving||testing;
  for(const id of jumpTargets)$('jump-'+id).disabled=busy;
  for(const id of ['connection-fields','persona-fields','pet-fields'])$(id).disabled=busy;
  $('follow').disabled=draft.reduceMotion;
  $('chat-shortcut').disabled=!draft.shortcutEnabled;
  $('save').disabled=!updatePersonaCount()||busy||needsConnection()||(!dirty()&&!cfg?.shortcutWarning);
  $('cancel').disabled=saving;
  $('remember').disabled=!cfg?.secureStorage||draft.clearKey;
  $('key').disabled=draft.clearKey;
  $('clear-key-row').hidden=!cfg?.hasKey||!sameAddress;
  $('key-state').textContent=modelProfile?'已载入收藏，若输入新 Key 将优先使用新值。':draft.clearKey?'保存时清除 Key。':cfg?.hasKey&&sameAddress?
    '已配置 Key。留空可继续使用。':'本机无鉴权 API 可留空。';
  if(cfg&&!cfg.secureStorage)$('key-state').textContent+=' 系统安全存储不可用，Key 仅在运行期间保留。';
}
function fill(config){
  report('test-status');
  cfg=config;
  modelProfile='';
  frameTimes={...config.settings.frameTimes};
  $('game-quiet').checked=config.settings.gameQuiet===true;
  window.refreshFrames?.();
  const s=config.settings;
  const preset=Object.entries(presets).find(([,p])=>p.protocol===s.protocol&&p.baseUrl===s.baseUrl);
  $('recovery-note').hidden=!config.settingsRecovery;
  $('preset').value=config.settingsRecovery?'recovery':s.protocol==='demo'?'offline':preset?.[0]??'custom';
  $('protocol').value=s.protocol==='demo'?'chat':s.protocol;
  $('base-url').value=s.protocol==='demo'?'':s.baseUrl;
  $('model').value=s.protocol==='demo'?'':s.model;
  $('key').value='';
  $('remember').checked=config.savedKey;
  $('clear-key').checked=false;
  $('persona-delete-previous').checked=false;
  $('persona-previous').hidden=typeof config.previousPersona!=='string';
  report('persona-status');
  $('persona-recovery').hidden=!config.personaPaused;
  $('persona').value=s.persona;
  $('top').checked=s.alwaysOnTop;
  $('follow').checked=s.followCursor!==false;
  $('remember-position').checked=s.rememberPosition===true;
  $('reduce-motion').checked=s.reduceMotion===true;
  $('reduce-motion').onchange?.();
  $('tools').checked=s.tools;
  $('chat-font-size').value=String(s.chatFontSize??14);
  $('send-key').value=s.sendKey==='ctrl-enter'?'ctrl-enter':'enter';
  $('shortcut-enabled').checked=s.shortcutEnabled===true;
  $('chat-shortcut').value=s.chatShortcut;
  $('shortcut-warning').textContent=config.shortcutWarning ? config.shortcutWarning+' 点「保存设置」可重试。' : '';
  $('shortcut-warning').hidden=!config.shortcutWarning;
  original=JSON.stringify(readDraft());
  refresh();
}
function clearEnteredKey(){
  modelProfile='';
  $('key').value='';
  $('clear-key').checked=false;
}
function edited(){
  report('save-status',dirty()?'有未保存的更改。':'');
  refresh();
}
$('preset').onchange=()=>{
  const preset=presets[$('preset').value];
  if(preset){
    $('protocol').value=preset.protocol;
    $('base-url').value=preset.baseUrl;
    $('model').value='';
  }
  clearEnteredKey();
  report('test-status');
  edited();
};
$('protocol').onchange=()=>{
  $('preset').value='custom';
  clearEnteredKey();
  report('test-status');
  edited();
};
$('base-url').oninput=()=>{
  report('test-status');
  $('preset').value='custom';
  clearEnteredKey();
};
$('clear-key').onchange=()=>{
  report('test-status');
  if($('clear-key').checked)$('key').value='';
  edited();
};
form.oninput=event=>{
  if(event.target.closest('#connection-fields'))report('test-status');
  if(event.target===$('model'))modelProfile='';
  edited();
};
$('persona').oninput=()=>report('persona-status');
const personaDialog=$('persona-dialog');
const personaPreview=$('persona-preview');
let pendingPersona=null;
$('persona-previous').onclick=()=>{
  if(typeof cfg?.previousPersona!=='string'||saving||testing||personaDialog.open)return;
  previewPersona(cfg.previousPersona,cfg.previousPersona===''?'上一版为空，确认将清空草稿':'预览上一版人设');
};
function previewPersona(text,title='预览人设'){
  $('persona-title').textContent=title;
  personaPreview.value=text;
  pendingPersona=text;
  personaDialog.showModal();
  personaPreview.scrollTop=0;
}
$('persona-recover').onclick=()=>{
  if(cfg?.personaPaused&&!saving&&!testing&&!personaDialog.open)
    previewPersona(cfg.pausedPersona.replace(/\r\n?/g,'\n'));
};
$('persona-backup').onclick=async()=>{
  const button=$('persona-backup');
  if(!cfg?.personaPaused||button.disabled||saving||testing)return;
  button.disabled=true;
  try{
    const written=await bridge.backupPersona();
    report('persona-status',written?'已备份旧人设原文。超限备份请先在文本编辑器中精简再导入。':'已取消备份。');
  }catch(err){report('persona-status',errorText(err),'error');}
  finally{button.disabled=false;}
};
$('import-persona').onclick=async()=>{
  const button=$('import-persona');
  if(!cfg||saving||testing||button.disabled||personaDialog.open)return;
  button.disabled=true;
  report('persona-status');
  try{
    const text=await bridge.importPersona();
    if(text===null||discardDialog.open||saving||testing)return;
    previewPersona(text);
  }catch(err){
    pendingPersona=null;
    personaPreview.value='';
    report('persona-status',errorText(err),'error');
  }finally{button.disabled=false;}
};
$('persona-cancel').onclick=()=>personaDialog.close();
personaDialog.onclose=()=>{
  if(personaDialog.open)return;
  pendingPersona=null;
  personaPreview.value='';
};
$('persona-apply').onclick=()=>{
  if(!personaDialog.open||pendingPersona===null)return;
  $('persona').value=pendingPersona;
  personaDialog.close();
  edited();
  $('persona').focus();
  report('persona-status','已填入人设草稿。点击「保存设置」后生效。');
};
$('export-persona').onclick=async()=>{
  const button=$('export-persona');
  if(!cfg||saving||testing||button.disabled)return;
  const text=$('persona').value;
  if(!updatePersonaCount())return;
  if(!text.trim()){
    report('persona-status','请先填写人设文字。','error');
    return;
  }
  button.disabled=true;
  report('persona-status','正在选择保存位置…');
  try{
    const written=await bridge.exportPersona(text);
    report('persona-status',written?'已将点击导出时的人设保存为 UTF-8 文本。':'已取消导出。',written?'success':'');
  }catch(err){report('persona-status',errorText(err),'error');}
  finally{button.disabled=false;}
};
let summary='',probeRevision=0;
function invalidateSummary(){
  probeRevision++;
  summary='';
  $('diagnostics').hidden=true;
  $('copy-summary').disabled=true;
}
function failureCategory(message){
  if(/^API 返回 HTTP (400|404)。服务端报告模型不可用/.test(message))return '模型不可用';
  const status=/^API 返回 HTTP (\d{3})。/.exec(message)?.[1];
  if(status)return ({401:'鉴权失败',403:'权限不足',404:'未找到资源',429:'请求受限'})[status]||
    (status.startsWith('5')?'服务端错误':'HTTP 错误');
  if(message.startsWith('无法连接 API：'))return '连接失败';
  return '其他错误';
}
function diagnosticText(draft,message){
  // Select fixed labels only. Never interpolate connection fields or error messages.
  const protocol=new Map([['chat','Chat Completions'],['responses','Responses'],
    ['anthropic','Anthropic Messages'],['json','JSON']]).get(draft.protocol);
  const mode=window.luceConnectionLabel({protocol:draft.protocol,baseUrl:draft.baseUrl});
  const version=cfg.appVersion;
  if(!protocol||!['本机接口','远程 API'].includes(mode)||typeof version!=='string'||!/^\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(version))return '';
  return ['应用版本：'+version,'接口协议：'+protocol,'连接类别：'+mode,'错误类别：'+failureCategory(message)].join('\n');
}
$('copy-summary').onclick=event=>{
  if(!event.isTrusted||!summary||testing||saving)return;
  let written=false;
  function supply(e){
    e.preventDefault();
    e.clipboardData.clearData();
    e.clipboardData.setData('text/plain',summary);
    written=true;
  }
  document.addEventListener('copy',supply,true);
  try{written=document.execCommand('copy')&&written;}
  catch{written=false;}
  finally{document.removeEventListener('copy',supply,true);}
  $('summary-note').textContent=written?'已复制四项排障信息。':'复制失败，请重试。';
};
$('test').onclick=async()=>{
  if(!cfg||testing||saving)return;
  const draft=readDraft();
  if(draft.protocol==='demo')return;
  testing=true;
  refresh();
  report('test-status','正在测试连接…');
  const revision=probeRevision;
  try{
    await bridge.test(draft);
    if(revision===probeRevision)report('test-status','连接成功。此测试未保存设置。','success');
  }catch(err){
    if(revision!==probeRevision)return;
    const message=errorText(err);
    report('test-status',message,'error');
    summary=diagnosticText(draft,message);
    if(summary){
      $('summary-note').textContent='仅含应用版本、接口协议、连接类别和错误类别。';
      $('copy-summary').disabled=false;
      $('diagnostics').hidden=false;
    }
  }finally{testing=false;refresh();$('test').focus();}
};
// null means no native request, false closes settings, true quits the app.
let pendingClose=null;
form.onsubmit=async event=>{
  event.preventDefault();
  if(personaDialog.open||needsConnection()||!updatePersonaCount()||(!dirty()&&!cfg?.shortcutWarning)||saving||testing)return;
  saving=true;
  refresh();
  report('save-status','正在保存…');
  try{
    const draft=readDraft();
    const config=await bridge.save(draft);
    fill(config);
    if(draft.deletePreviousPersona)report('persona-status','已清除上一版人设备份。','success');
    if(config.positionWarning)report('save-status',config.positionWarning,'error');
    else report('save-status',config.clearedChat?'已保存。旧会话已清空。':'已保存。','success');
  }catch(err){
    // Refresh only the saved binding status. Keep every unsaved field intact.
    if(cfg.settings.shortcutEnabled){
      try{
        const {shortcutWarning}=await bridge.config();
        if(shortcutWarning){
          cfg.shortcutWarning=shortcutWarning;
          $('shortcut-warning').textContent=shortcutWarning+' 点「保存设置」可重试。';
          $('shortcut-warning').hidden=false;
        }
      }catch{ /* Keep the original save error. */ }
    }
    report('save-status',errorText(err),'error');
  }
  finally{
    saving=false;
    refresh();
    if(pendingClose!==null){
      const quit=pendingClose;
      pendingClose=null;
      requestClose(quit);
    }
  }
};
async function close(quit){
  try{await bridge.close(quit);}
  catch(err){report('save-status',errorText(err),'error');}
}
function requestClose(quit=false){
  if(saving)return;
  if(personaDialog.open){personaDialog.close();return;}
  if(!dirty()){void close(quit);return;}
  quitAfterClose=quitAfterClose||quit;
  if(!discardDialog.open)discardDialog.showModal();
}
$('cancel').onclick=()=>requestClose();
$('continue').onclick=()=>discardDialog.close();
$('discard').onclick=()=>{
  const quit=quitAfterClose;
  discardDialog.close();
  void close(quit);
};
discardDialog.onclose=()=>{quitAfterClose=false;};
bridge.onCloseRequest((quit=false)=>{
  if(saving){
    pendingClose=pendingClose||quit;
    return;
  }
  requestClose(quit);
});
document.addEventListener('keydown',event=>{
  if(personaDialog.open){
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s')event.preventDefault();
    return;
  }
  if(event.isComposing||discardDialog.open)return;
  if(event.key==='Escape'){event.preventDefault();requestClose();}
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
    event.preventDefault();
    form.requestSubmit();
  }
});
function focusConnection(){
  if(!cfg?.settingsRecovery||personaDialog.open||discardDialog.open)return;
  $('preset').focus();
  $('connection-heading').scrollIntoView?.({block:'start'});
}
bridge.onFocusConnection?.(focusConnection);
bridge.config().then(config=>{fill(config);focusConnection();}).catch(err=>report('save-status',errorText(err),'error'));

// These snapshots never contain a cleartext key in the renderer.
if(bridge.profiles){
  for(const kind of ['model','persona']){
    const control=name=>$(kind+'-book-'+name);
    const list=control('list');
    async function reload(){
      const rows=await bridge.profiles(kind,'list');
      list.replaceChildren();
      for(const row of rows){
        const option=document.createElement('option');
        option.value=row.id;option.textContent=row.name;list.append(option);
      }
      control('load').disabled=control('remove').disabled=!rows.length;
    }
    const feedback=text=>{control('status').textContent=text;};
    for(const action of ['add','load','remove'])control(action).onclick=async()=>{
      if(!cfg||saving||testing)return;
      try{
        const id=list.value;
        if(action==='add'){
          if(dirty())throw Error('请先保存设置，再收藏正在使用的版本。');
          await bridge.profiles(kind,'add',control('name').value,kind==='model'&&control('include').checked);
          control('name').value='';
          if(kind==='model')control('include').checked=false;
          await reload();feedback('已加密收藏。');
        }else if(action==='remove'){
          if(!id||!window.confirm('删除这份本机收藏？当前使用中的设置保持不变。'))return;
          await bridge.profiles(kind,'delete',id);
          if(kind==='model'&&modelProfile===id){modelProfile='';edited();}
          await reload();feedback('已删除。');
        }else{
          const item=await bridge.profiles(kind,'get',id);
          if(saving||testing||list.value!==id)return;
          if(kind==='persona'){previewPersona(item,'载入收藏的人设');return;}
          if(!window.confirm('用以下方案替换连接草稿？保存设置后生效。\n'+item.protocol+' · '+item.model+'\n'+item.baseUrl+
            (item.hasKey?'\n使用此方案加密保存的 Key。':'\n此方案不带 Key，需要时请重新填写。')))return;
          clearEnteredKey();modelProfile=id;
          $('preset').value='custom';$('protocol').value=item.protocol;
          $('base-url').value=item.baseUrl;$('model').value=item.model;
          $('remember').checked=item.hasKey;
          report('test-status');edited();feedback('已载入连接草稿，请核对后保存。');
        }
      }catch(err){feedback(errorText(err));}
    };
    reload().catch(err=>feedback(errorText(err)));
  }
}
