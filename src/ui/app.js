'use strict';
const $=id=>document.getElementById(id);
const bridge=window.luce;
let cfg,busy=false,picking=false,selection=null;
const canvas=$('avatar'),ctx=canvas.getContext('2d'),avatar=new Image();
const originalMotion={
  idle:[0,[280,110,110,140,140,320]],'running-right':[1,[120,120,120,120,120,120,120,220]],
  'running-left':[2,[120,120,120,120,120,120,120,220]],waving:[3,[140,140,140,280]],
  jumping:[4,[140,140,140,140,280]],failed:[5,[140,140,140,140,140,140,140,240]],
  waiting:[6,[150,150,150,150,150,260]],running:[7,[120,120,120,120,120,220]],review:[8,[150,150,150,150,150,280]]
};
const motion=typeof refinedMotion === 'object' ? refinedMotion : originalMotion;
let activeMotion=motion;
let customPet=null, skinRevision=0;
function displaySkin(skin){
  const revision=++skinRevision;
  if(!skin){customPet=null;return;}
  const image=new Image();
  image.onload=()=>{
    if(revision!==skinRevision)return;
    customPet={image,cells:skin.cells,motion:customFrames(skin.cells,originalMotion)};
    start=performance.now();
  };
  image.onerror=()=>{if(revision===skinRevision)customPet=null;};
  image.src=skin.src;
}
let state='idle',start=performance.now(),gaze=-1,gazeUntil=0;
let heldArrow=null;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
function animation(name){
  if(!motion[name])return;
  heldArrow=null;
  state=name;start=performance.now();
}
function paint(t){
  const sheet=customPet?.image||avatar, timeline=customPet?.motion||activeMotion;
  if(sheet.complete&&sheet.naturalWidth){
    let [row,durations,columns]=timeline[state];
    let elapsed=Math.max(0,t-start),col=0;
    const total=durations.reduce((a,b)=>a+b,0);
    if(heldArrow && elapsed>=total){
      elapsed%=total;
      start=t-elapsed;
    } else if(elapsed>=total&&!['idle','running','waiting'].includes(state)){
      animation('idle');[row,durations,columns]=timeline.idle;elapsed=0;
    }
    if(state==='idle'&&cfg?.settings.followCursor!==false&&gaze>=0&&t<gazeUntil&&!reduced.matches&&(!customPet||customPet.cells[9+Math.floor(gaze/8)].includes(gaze%8))){row=9+Math.floor(gaze/8);col=gaze%8;columns=null;}
    else if(!reduced.matches){let k=elapsed%durations.reduce((a,b)=>a+b,0);while(k>=durations[col]&&col<durations.length-1){k-=durations[col];col++;}}
    ctx.clearRect(0,0,192,208);ctx.drawImage(sheet,(columns?columns[col]:col)*192,row*208,192,208,0,0,192,208);
  }
  requestAnimationFrame(paint);
}
avatar.onerror=() => {
  if(activeMotion === originalMotion) return;
  activeMotion=originalMotion;
  avatar.src='../../assets/luce.png';
};
avatar.src=activeMotion===originalMotion?'../../assets/luce.png':'../../assets/luce-motion-refined.webp';
requestAnimationFrame(paint);
if(bridge.onSkin){
  bridge.onSkin(displaySkin);
  const initialRevision=skinRevision;
  bridge.skin().then(skin=>{if(skinRevision===initialRevision)displaySkin(skin);}).catch(()=>{});
}
bridge.onState(animation);
bridge.onGaze(direction=>{
  if(cfg?.settings.followCursor===false || !Number.isInteger(direction) || direction<0 || direction>=16){
    gaze=-1;
    return;
  }
  gaze=direction;
  gazeUntil=performance.now()+1600;
});
$('sprite').onclick=()=>{if(!busy)animation('waving');};
$('sprite').ondblclick=()=>{if(!busy)animation('jumping');};
$('sprite').onkeydown=e=>{
  const key={ArrowLeft:'running-left',ArrowRight:'running-right',ArrowUp:'jumping'}[e.key];
  if(!key||busy)return;
  e.preventDefault();
  if(e.repeat)return;
  animation(key);
  if(e.key==='ArrowLeft'||e.key==='ArrowRight')heldArrow=e.key;
};
function releaseArrow(){heldArrow=null;}
$('sprite').onkeyup=e=>{if(e.key===heldArrow)releaseArrow();};
$('sprite').onblur=releaseArrow;
window.onblur=releaseArrow;
$('min').onclick=()=>bridge.minimize();
$('quit').onclick=()=>bridge.quit();
const protocolLabels={demo:'离线演示',chat:'Chat Completions',responses:'Responses',anthropic:'Anthropic Messages',json:'自定义 JSON'};
function alertText(e){return String(e?.message??e).replace(/^.*?Error:\s*/,'').slice(0,320);}
function nearBottom(){
  const list=$('messages');
  return list.scrollHeight-list.clientHeight-list.scrollTop<=32;
}
function scrollToLatest(){
  const list=$('messages');
  list.scrollTop=list.scrollHeight;
}
function line(text,role,temporary=false,follow=true){
  const node=document.createElement('div');node.className='bubble '+role;node.textContent=text;
  if(temporary)node.classList.add('attachment-turn');
  $('messages').append(node);
  while($('messages').childElementCount>60)$('messages').firstElementChild.remove();
  if(follow)scrollToLatest();
  return node;
}
function showReply(text,temporary,follow){
  const bubble=line(text,'assistant',temporary,false);
  const button=document.createElement('button');
  button.type='button';
  button.className='copy-reply';
  button.textContent='复制回复';
  button.onclick=event=>{
    if(!event.isTrusted)return;
    let supplied=false;
    function writeReply(copyEvent){
      copyEvent.preventDefault();
      copyEvent.clipboardData.setData('text/plain',text);
      supplied=true;
    }
    document.addEventListener('copy',writeReply,true);
    try{
      const copied=document.execCommand('copy')&&supplied;
      button.textContent=copied?'已复制':'复制失败，点此重试';
    }catch{
      button.textContent='复制失败，点此重试';
    }finally{
      document.removeEventListener('copy',writeReply,true);
    }
  };
  bubble.append(button);
  if(follow)scrollToLatest();
}
function attachmentStatus(text=''){
  $('attachment-status').textContent=text;
  $('attachment-status').hidden=!text;
}
function showAttachments(){
  const scope=$('docx-scope');
  scope.hidden=!selection?.docx;
  scope.textContent=selection?.docx
    ? (selection.hasTable?'此文档含表格，表格内容已略过。':'')+'仅预览普通正文段落。请核对下方将发送的文字。'
    : '';
  $('pdf-preview').textContent=selection?.documentText??selection?.pdfText??'';
  $('pdf-preview').hidden=!(selection?.documentText||selection?.pdfText);
  $('attachment-preview').hidden=!selection;
  const list=$('attachment-list');
  list.replaceChildren();
  const preview=$('shot-preview');
  preview.hidden=!selection?.preview;
  if(selection?.preview)preview.src=selection.preview;else preview.removeAttribute?.('src');
  if(!selection)return;
  for(const {name,size} of selection.files){
    const item=document.createElement('li');
    item.textContent=name+' · '+new Intl.NumberFormat('zh-CN').format(size)+' 字节';
    list.append(item);
  }
  $('attachment-target').textContent='目标 API：'+selection.endpoint+' · '+selection.model;
}
let attachmentVersion=0,activePaste=0;
let pdfDraft=null,pdfReading=false,pdfCancelled=false;
bridge.onImagePaste(()=>{
  if(busy||picking||pdfDraft){attachmentStatus('请等当前操作完成后再粘贴。');return 0;}
  if(selection){attachmentStatus('已选有附件。请先移除，再粘贴图片。');return 0;}
  attachmentStatus('正在读取粘贴图片…');
  activePaste=++attachmentVersion;
  composerButtons();
  return activePaste;
},version=>version===attachmentVersion && !busy && !picking && !pdfDraft && !selection,next=>{
  selection=next;
  showAttachments();
  attachmentStatus();
},err=>attachmentStatus(alertText(err)),version=>{
  if(activePaste===version)activePaste=0;
  composerButtons();
});
function composerButtons(){
  for(const id of ['send','capture','pick-attachments','pick-pdf','clear-attachments','reset'])$(id).disabled=busy||picking||Boolean(pdfDraft);
  if(activePaste && activePaste===attachmentVersion)$('send').disabled=true;
}
async function chooseAttachment(capture){
  if(busy||picking)return;
  attachmentVersion++;
  picking=true;composerButtons();attachmentStatus();
  try{
    const next=capture?await bridge.capture():await bridge.pickAttachments();
    if(next){selection=next;showAttachments();if(next.docx)$('pdf-preview').focus();}
  }catch(e){if(selection){await bridge.clearAttachments(selection.id).catch(()=>{});selection=null;showAttachments();}attachmentStatus(alertText(e));}
  finally{picking=false;composerButtons();}
}
function closePdf(){
  pdfDraft=null;
  $('pdf-pages').hidden=true;
  $('pdf-range').hidden=true;
}
async function readPdfPages(choose){
  if(busy||picking||(!choose&&!pdfDraft))return;
  attachmentVersion++;
  picking=true;pdfReading=true;pdfCancelled=false;
  $('pdf-pages').hidden=false;
  $('pdf-extract').disabled=true;
  composerButtons();attachmentStatus();
  try{
    if(choose){
      $('pdf-source').textContent='选择并检查 PDF…';
      const draft=await bridge.pickPdf();
      if(pdfCancelled||!draft){closePdf();return;}
      pdfDraft=draft;
      $('pdf-source').textContent=draft.name+' · 共 '+draft.pages+' 页，每次最多选连续 8 页。';
      for(const id of ['pdf-first','pdf-last']){$(id).max=draft.pages;$(id).value='1';}
      $('pdf-range').hidden=false;$('pdf-first').focus();
    }else{
      const next=await bridge.extractPdf(pdfDraft.id,Number($('pdf-first').value),Number($('pdf-last').value));
      if(pdfCancelled){
        if(next){selection=null;showAttachments();await bridge.clearAttachments(next.id);}
        return;
      }
      selection=next;closePdf();showAttachments();$('pdf-preview').focus();
    }
  }catch(err){
    if(choose)closePdf();
    if(!pdfCancelled)attachmentStatus(alertText(err));
  }finally{
    picking=false;pdfReading=false;$('pdf-extract').disabled=false;composerButtons();
  }
}
$('pick-pdf').onclick=()=>readPdfPages(true);
$('pdf-extract').onclick=()=>readPdfPages(false);
$('pdf-cancel').onclick=async()=>{
  pdfCancelled=true;closePdf();
  try{await bridge.cancelPdf();}catch(err){attachmentStatus(alertText(err));}
  if(!pdfReading)composerButtons();
};
$('capture').onclick=()=>chooseAttachment(true);
$('pick-attachments').onclick=()=>chooseAttachment(false);
$('clear-attachments').onclick=async()=>{
  if(!selection||busy||picking)return;
  picking=true;composerButtons();
  try{await bridge.clearAttachments(selection.id);selection=null;showAttachments();attachmentStatus();}
  catch(e){attachmentStatus(alertText(e));}
  finally{picking=false;composerButtons();}
};
function status(){if(cfg)$('connection').textContent=protocolLabels[cfg.settings.protocol]+(cfg.settings.model?' · '+cfg.settings.model:'');}
function showChat(){
  if($('workspace').hidden){$('workspace').hidden=false;bridge.layout(true);}
  $('message').focus();
}
$('chat-toggle').onclick=showChat;
bridge.onShowChat(showChat);
$('settings-toggle').onclick=()=>bridge.openSettings().catch(err=>line(alertText(err),'error'));
$('close').onclick=()=>{attachmentVersion++;attachmentStatus();$('workspace').hidden=true;bridge.layout(false);$('sprite').focus();};
$('reset').onclick=async()=>{
  attachmentVersion++;
  try{await bridge.reset();selection=null;showAttachments();attachmentStatus();$('messages').replaceChildren();line('好，重新开始。','assistant');animation('review');}
  catch(e){line(alertText(e),'error');}
};
let partial=null;
bridge.onDelta(delta=>{
  if(!busy)return;
  const follow=nearBottom();
  if(!partial)partial=line('','assistant',true,false);
  partial.textContent+=delta;
  if(follow)scrollToLatest();
});
$('stop').onclick=()=>bridge.stop().catch(e=>attachmentStatus(alertText(e)));
function displayMemories(data){
  $('memory-enabled').checked=data.enabled;
  const list=$('memory-id');
  list.replaceChildren();
  for(const entry of [{id:'',text:'本轮不使用记忆'},...data.items]){
    const opt=document.createElement('option');opt.value=entry.id;opt.textContent=entry.text;list.append(opt);
  }
  list.value='';
  $('remember').disabled=!data.enabled;
  $('memory-input').disabled=!data.enabled;
}
$('memory-panel').ontoggle=async()=>{
  if(!$('memory-panel').open)return;
  try{displayMemories(await bridge.memories());}catch(e){attachmentStatus(alertText(e));}
};
async function changeMemory(action,value){
  try{displayMemories(await bridge.changeMemory(action,value));$('memory-input').value='';}
  catch(e){attachmentStatus(alertText(e));}
}
$('memory-enabled').onchange=()=>changeMemory('enable',$('memory-enabled').checked);
$('remember').onclick=()=>changeMemory('remember',$('memory-input').value);
$('forget').onclick=()=>changeMemory('forget',$('memory-id').value);
$('send-form').onsubmit=async e=>{
  e.preventDefault();
  const input=$('message'),draft=input.value,text=draft.trim(),batch=selection;
  if(!text||busy||picking||pdfDraft||(activePaste && activePaste===attachmentVersion))return;
  const memoryId=$('memory-enabled').checked?$('memory-id').value:'';
  attachmentVersion++;
  busy=true;partial=null;$('stop').hidden=false;$('send').hidden=true;composerButtons();attachmentStatus();
  for(const turn of $('messages').querySelectorAll('.attachment-turn'))turn.remove();
  let sentBubble;
  if(!batch&&!memoryId){input.value='';sentBubble=line(text,'user');}
  else input.readOnly=true;
  try{
    const out=await bridge.chat(text,batch?.id,{memoryId,withHistory:$('with-history').checked!==false});
    // Measure before removing the streaming bubble changes the scroll range.
    const follow=nearBottom();
    if(partial){partial.remove();partial=null;}
    if(out.stopped){selection=null;showAttachments();attachmentStatus('已停止，本轮不会进入后续对话。');return;}
    if(out.cancelled)return;
    if(batch||memoryId){
      input.value='';selection=null;showAttachments();
      line(text,'user',true,false);
    }
    showReply(out.text,Boolean(batch||memoryId),follow);
  }catch(err){
    const follow=nearBottom();
    if(batch){
      await bridge.clearAttachments(batch.id).catch(()=>{});
      selection=null;showAttachments();
    }
    // Keep a newer draft intact and never resend automatically.
    if(sentBubble&&input.value===''){
      input.value=draft;sentBubble.remove();
      attachmentStatus('发送失败，原消息已放回输入框，请手动重试。');
    }
    line(alertText(err),'error',false,follow);
  }finally{partial?.remove();partial=null;$('memory-id').value='';$('stop').hidden=true;$('send').hidden=false;busy=false;input.readOnly=false;composerButtons();input.focus();}
};
$('message').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('send-form').requestSubmit();}};
bridge.onConfig(config=>{
  cfg=config;
  if(!cfg.settings.followCursor)gaze=-1;
  if(cfg.clearedChat){attachmentVersion++;closePdf();composerButtons();selection=null;showAttachments();attachmentStatus();$('messages').replaceChildren();}
  status();
});
bridge.config().then(v=>{cfg=v;status();line('你好，我是 Luce。可以先用离线演示，或到设置接入自己的模型。','assistant');if(v.shortcutWarning)line(v.shortcutWarning+' 可在设置中重试。','error');}).catch(e=>line(alertText(e),'error'));
