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
  $('save').disabled=busy||(!dirty()&&!cfg?.shortcutWarning);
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
  if((!dirty()&&!cfg?.shortcutWarning)||saving||testing)return;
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
  if(event.isComposing||discardDialog.open)return;
  if(event.key==='Escape'){event.preventDefault();requestClose();}
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
    event.preventDefault();
    form.requestSubmit();
  }
});
bridge.config().then(fill).catch(err=>report('save-status',errorText(err),'error'));
