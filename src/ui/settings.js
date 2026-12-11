'use strict';
const $=id=>document.getElementById(id);
const bridge=window.luceSettings;
const presets={
  openai:{protocol:'responses',baseUrl:'https://api.openai.com/v1'},
  anthropic:{protocol:'anthropic',baseUrl:'https://api.anthropic.com/v1'},
  ollama:{protocol:'chat',baseUrl:'http://127.0.0.1:11434/v1'}
};
const form=$('settings-form'), discardDialog=$('discard-dialog');
let cfg, original='', saving=false, testing=false, quitAfterClose=false;

function readDraft(){
  const offline=$('preset').value==='offline';
  return {
    protocol:offline?'demo':$('protocol').value,baseUrl:offline?'':$('base-url').value.trim(),
    model:offline?'':$('model').value.trim(),key:offline?'':$('key').value,
    remember:!offline&&$('remember').checked,clearKey:!offline&&$('clear-key').checked,
    shortcutEnabled:$('shortcut-enabled').checked,chatShortcut:$('chat-shortcut').value,
    persona:$('persona').value,alwaysOnTop:$('top').checked,followCursor:$('follow').checked,tools:$('tools').checked
  };
}
function dirty(){return Boolean(cfg)&&JSON.stringify(readDraft())!==original;}
function report(id,text='',type=''){
  const node=$(id);
  node.textContent=text;
  node.dataset.type=type;
  if(id==='test-status')node.hidden=!text;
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
  $('offline-note').hidden=!offline;
  const busy=!cfg||saving||testing;
  for(const id of ['connection-fields','persona-fields','pet-fields'])$(id).disabled=busy;
  $('chat-shortcut').disabled=!draft.shortcutEnabled;
  $('save').disabled=!updatePersonaCount()||busy||(!dirty()&&!cfg?.shortcutWarning);
  $('cancel').disabled=saving;
  $('remember').disabled=!cfg?.secureStorage||draft.clearKey;
  $('key').disabled=draft.clearKey;
  $('clear-key-row').hidden=!cfg?.hasKey||!sameAddress;
  $('key-state').textContent=draft.clearKey?'保存时清除 Key。':cfg?.hasKey&&sameAddress?
    '已配置 Key。留空可继续使用。':'本机无鉴权 API 可留空。';
  if(cfg&&!cfg.secureStorage)$('key-state').textContent+=' 系统安全存储不可用，Key 仅在运行期间保留。';
}
function fill(config){
  cfg=config;
  const s=config.settings;
  const preset=Object.entries(presets).find(([,p])=>p.protocol===s.protocol&&p.baseUrl===s.baseUrl);
  $('preset').value=s.protocol==='demo'?'offline':preset?.[0]??'custom';
  $('protocol').value=s.protocol==='demo'?'chat':s.protocol;
  $('base-url').value=s.protocol==='demo'?'':s.baseUrl;
  $('model').value=s.protocol==='demo'?'':s.model;
  $('key').value='';
  $('remember').checked=config.savedKey;
  $('clear-key').checked=false;
  $('persona').value=s.persona;
  $('top').checked=s.alwaysOnTop;
  $('follow').checked=s.followCursor!==false;
  $('tools').checked=s.tools;
  $('shortcut-enabled').checked=s.shortcutEnabled===true;
  $('chat-shortcut').value=s.chatShortcut;
  $('shortcut-warning').textContent=config.shortcutWarning ? config.shortcutWarning+' 点「保存设置」可重试。' : '';
  $('shortcut-warning').hidden=!config.shortcutWarning;
  original=JSON.stringify(readDraft());
  refresh();
}
function clearEnteredKey(){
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
  $('preset').value='custom';
  clearEnteredKey();
};
$('clear-key').onchange=()=>{
  if($('clear-key').checked)$('key').value='';
  edited();
};
form.oninput=event=>{
  if(event.target.closest('#connection-fields'))report('test-status');
  edited();
};
$('persona').oninput=()=>report('persona-status');
const personaDialog=$('persona-dialog');
const personaPreview=$('persona-preview');
let pendingPersona=null;
$('import-persona').onclick=async()=>{
  const button=$('import-persona');
  if(!cfg||saving||testing||button.disabled||personaDialog.open)return;
  button.disabled=true;
  report('persona-status');
  try{
    const text=await bridge.importPersona();
    if(text===null||discardDialog.open||saving||testing)return;
    personaPreview.value=text;
    pendingPersona=text;
    personaDialog.showModal();
    personaPreview.scrollTop=0;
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
$('test').onclick=async()=>{
  if(!cfg||testing||saving||readDraft().protocol==='demo')return;
  testing=true;
  refresh();
  report('test-status','正在测试连接…');
  try{
    await bridge.test(readDraft());
    report('test-status','连接成功。此测试未保存设置。','success');
  }catch(err){report('test-status',errorText(err),'error');}
  finally{testing=false;refresh();$('test').focus();}
};
form.onsubmit=async event=>{
  event.preventDefault();
  if(personaDialog.open||!updatePersonaCount()||(!dirty()&&!cfg?.shortcutWarning)||saving||testing)return;
  saving=true;
  refresh();
  report('save-status','正在保存…');
  try{
    const config=await bridge.save(readDraft());
    fill(config);
    report('save-status',config.clearedChat?'已保存。旧会话已清空。':'已保存。','success');
  }catch(err){report('save-status',errorText(err),'error');}
  finally{saving=false;refresh();}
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
bridge.onCloseRequest(requestClose);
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
bridge.config().then(fill).catch(err=>report('save-status',errorText(err),'error'));
