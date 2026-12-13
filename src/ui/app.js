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
let paintQueued=false;
function queuePaint(){
  if(paintQueued)return;
  paintQueued=true;
  requestAnimationFrame(paint);
}
function displaySkin(skin){
  const revision=++skinRevision;
  function restoreDefault(){
    if(revision!==skinRevision||!customPet)return;
    customPet=null;
    queuePaint();
  }
  if(!skin)return restoreDefault();
  const image=new Image();
  image.onload=()=>{
    if(revision!==skinRevision)return;
    customPet={image,cells:skin.cells,motion:customFrames(skin.cells,originalMotion,cfg?.settings.frameTimes)};
    start=performance.now();
    queuePaint();
  };
  image.onerror=restoreDefault;
  image.src=skin.src;
}
let state='idle',start=performance.now(),gaze=-1,gazeUntil=0;
let heldArrow=null;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
function motionReduced(){return reduced.matches||cfg?.settings.reduceMotion===true;}
function resetMotion(){
  gaze=-1;
  animation('idle');
  queuePaint();
}
reduced.addEventListener?.('change',resetMotion);
function animation(name,manual=false){
  if(!motion[name])return;
  heldArrow=null;
  state=motionReduced()&&!manual?'idle':name;
  if(manual)queuePaint();
  start=performance.now();
}
// Keep timing and input live, but reuse the canvas while its source cell is unchanged.
let drawnSheet=null,drawnRow,drawnColumn;
function invalidateFrame(){drawnSheet=null;queuePaint();}
canvas.oncontextrestored=invalidateFrame;
avatar.onload=invalidateFrame;
function paint(t){
  paintQueued=false;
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
    if(state==='idle'&&cfg?.settings.followCursor!==false&&gaze>=0&&t<gazeUntil&&!motionReduced()&&(!customPet||customPet.cells[9+Math.floor(gaze/8)].includes(gaze%8))){row=9+Math.floor(gaze/8);col=gaze%8;columns=null;}
    else if(!motionReduced()){let k=elapsed%durations.reduce((a,b)=>a+b,0);while(k>=durations[col]&&col<durations.length-1){k-=durations[col];col++;}}
    const column=columns?columns[col]:col;
    if(sheet!==drawnSheet||row!==drawnRow||column!==drawnColumn){
      ctx.clearRect(0,0,192,208);
      ctx.drawImage(sheet,column*192,row*208,192,208,0,0,192,208);
      drawnSheet=sheet;
      drawnRow=row;
      drawnColumn=column;
    }
  }
  // Reduced idle wakes on input, preference changes or a new drawable image.
  if(!motionReduced()||state!=='idle')queuePaint();
}
avatar.onerror=() => {
  if(activeMotion === originalMotion) return;
  activeMotion=originalMotion;
  avatar.src='../../assets/luce.png';
};
avatar.src=activeMotion===originalMotion?'../../assets/luce.png':'../../assets/luce-motion-refined.webp';
queuePaint();
if(bridge.onSkin){
  bridge.onSkin(displaySkin);
  const initialRevision=skinRevision;
  bridge.skin().then(skin=>{if(skinRevision===initialRevision)displaySkin(skin);}).catch(()=>{});
}
bridge.onState(animation);
bridge.onGaze(direction=>{
  if(motionReduced()||cfg?.settings.followCursor===false || !Number.isInteger(direction) || direction<0 || direction>=16){
    gaze=-1;
    return;
  }
  gaze=direction;
  gazeUntil=performance.now()+1600;
});
$('sprite').onclick=()=>{if(!busy)animation('waving',true);};
$('sprite').ondblclick=()=>{if(!busy)animation('jumping',true);};
$('sprite').onkeydown=e=>{
  const key={ArrowLeft:'running-left',ArrowRight:'running-right',ArrowUp:'jumping'}[e.key];
  if(!key||busy)return;
  e.preventDefault();
  if(e.repeat)return;
  animation(key,true);
  if(e.key==='ArrowLeft'||e.key==='ArrowRight')heldArrow=e.key;
};
function releaseArrow(){heldArrow=null;}
$('sprite').onkeyup=e=>{if(e.key===heldArrow)releaseArrow();};
$('sprite').onblur=releaseArrow;
window.onblur=releaseArrow;
function windowError(err){
  const toast=$('pet-toast');
  toast.textContent=alertText(err);toast.hidden=false;
  if(!$('workspace').hidden)attachmentStatus(toast.textContent);
}
$('min').onclick=()=>bridge.minimize().catch(windowError);
$('quit').onclick=()=>bridge.quit().catch(windowError);
function alertText(e){return String(e?.message??e).replace(/^.*?Error:\s*/,'').slice(0,320);}
// Only rendered turns are eligible. Never index controls, drafts or streaming text.
const searchable=new WeakSet();
const findText=$('find-text');
let finding=false,findComposing=false,hit=null;
function refreshFind(step=0,locate=false){
  if(!finding||findComposing)return;
  const query=findText.value;
  let total=0,current=-1;
  const groups=[];
  // Count per bubble instead of allocating a Range for every occurrence.
  if(query)for(const bubble of $('messages').children){
    if(!searchable.has(bubble))continue;
    const node=bubble.firstChild;
    if(!node?.data)continue;
    const start=total;
    for(let i=node.data.indexOf(query);i!==-1;i=node.data.indexOf(query,i+query.length)){
      if(hit?.node===node&&hit.offset===i)current=total;
      total++;
    }
    if(total>start)groups.push({node,start});
  }
  CSS.highlights.delete('chat-hit');
  hit=null;
  $('find-prev').disabled=$('find-next').disabled=!total;
  $('find-count').textContent=query?'无匹配':'';
  if(!total)return;
  if(current<0&&!locate){$('find-count').textContent='共 '+total+' 处';return;}
  const index=current<0?(step<0?total-1:0):(current+step+total)%total;
  const {node,start}=groups.findLast(group=>group.start<=index);
  let offset=node.data.indexOf(query);
  for(let i=start;i<index;i++)offset=node.data.indexOf(query,offset+query.length);
  hit={node,offset};
  const range=document.createRange();
  range.setStart(node,offset);
  range.setEnd(node,offset+query.length);
  CSS.highlights.set('chat-hit',new Highlight(range));
  $('find-count').textContent=(index+1)+' / '+total;
  if(locate){
    const list=$('messages');
    list.scrollTop+=range.getBoundingClientRect().top-list.getBoundingClientRect().top-list.clientHeight/3;
    updateLatest();
  }
}
function closeFind(restore=true){
  if(!finding)return;
  finding=findComposing=false;
  hit=null;
  findText.value='';
  CSS.highlights.delete('chat-hit');
  $('find-count').textContent='';
  $('find-bar').hidden=true;
  $('find-open').setAttribute('aria-expanded','false');
  if(restore)$('find-open').focus({preventScroll:true});
  updateLatest();
}
$('find-open').onclick=()=>{
  if(finding)return closeFind();
  finding=true;
  $('find-bar').hidden=false;
  $('find-open').setAttribute('aria-expanded','true');
  refreshFind();
  findText.focus({preventScroll:true});
};
$('find-close').onclick=()=>closeFind();
$('find-prev').onclick=()=>refreshFind(-1,true);
$('find-next').onclick=()=>refreshFind(1,true);
findText.oninput=()=>{if(!findComposing){hit=null;refreshFind(0,true);}};
findText.oncompositionstart=()=>{findComposing=true;};
findText.oncompositionend=()=>{findComposing=false;findText.oninput();};
$('find-bar').onkeydown=e=>{
  if(findComposing||e.isComposing||e.keyCode===229)return;
  if(e.key==='Escape'){e.preventDefault();closeFind();}
  else if(e.key==='Enter'&&e.target===findText){
    e.preventDefault();
    refreshFind(e.shiftKey?-1:1,true);
  }
};
function nearBottom(){
  const list=$('messages');
  return list.scrollHeight-list.clientHeight-list.scrollTop<=32;
}
function updateLatest(){
  const button=$('chat-latest');
  const hide=!$('messages').childElementCount||nearBottom();
  if(hide&&document.activeElement===button)$('messages').focus({preventScroll:true});
  button.hidden=hide;
}
$('messages').onscroll=updateLatest;
if(typeof ResizeObserver!=='undefined')new ResizeObserver(updateLatest).observe($('messages'));
$('chat-latest').onclick=()=>{
  closeFind(false);
  scrollToLatest();
  $('messages').focus({preventScroll:true});
};
function scrollToLatest(){
  const list=$('messages');
  list.scrollTop=list.scrollHeight;
  $('chat-latest').hidden=true;
}
function line(text,role,temporary=false,follow=true){
  $('export-result').hidden=true;
  const node=document.createElement('div');node.className='bubble '+role;node.textContent=text;
  if(temporary)node.classList.add('attachment-turn');
  if(role==='user')searchable.add(node);
  $('messages').append(node);
  while($('messages').childElementCount>60)$('messages').firstElementChild.remove();
  if(follow&&!finding)scrollToLatest();
  refreshFind();
  return node;
}
const exportPairs=new WeakMap();
$('export-chat').onclick=async()=>{
  if(busy||picking||pdfDraft||activePaste)return;
  const visible=new Set($('messages').children),ids=[];
  for(const node of visible){
    const pair=exportPairs.get(node);
    if(pair&&visible.has(pair.question))ids.push(pair.id);
  }
  const result=$('export-result');
  const report=text=>{result.textContent=text;result.hidden=false;};
  if(!ids.length)return report('没有可导出的完整普通问答。附件、记忆、工具及无法确认完成的回复均跳过。');
  picking=true;composerButtons();
  try{
    if(await bridge.exportChat(ids))report('已保存 '+ids.length+' 轮普通问答。');
  }catch(err){report(alertText(err));}
  finally{picking=false;composerButtons();}
};
// Recognize only standalone fences. Never interpret or render their contents.
function fencedCode(text){
  const lines=text.split('\n'),blocks=[];
  let fence='',start=0,language='';
  for(let i=0;i<lines.length&&blocks.length<8;i++){
    const match=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i].replace(/\r$/,''));
    if(!match)continue;
    const [,marks,info]=match;
    if(!fence){
      if(marks[0]==='`'&&info.includes('`'))break;
      fence=marks;
      language=info.trim();
      start=i+1;
    }else if(marks.startsWith(fence)&&/^[ \t]*$/.test(info)){
      const code=lines.slice(start,i).join('\n').replace(/\r$/,'');
      if(code.trim()&&/^[\w.+#-]{0,32}$/.test(language))blocks.push({code,language});
      fence='';
    }
  }
  return blocks;
}
function copyButton(label,text){
  const button=document.createElement('button');
  button.type='button';
  button.className='copy-reply';
  button.textContent=label;
  button.title=label;
  button.onclick=event=>{
    if(!event.isTrusted)return;
    let supplied=false;
    function writeReply(copyEvent){
      copyEvent.preventDefault();
      copyEvent.clipboardData.clearData?.();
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
  return button;
}
function showReply(text,temporary,follow,plainComplete){
  const bubble=line(text,'assistant',temporary,false);
  bubble.append(copyButton('复制回复',text));
  if(plainComplete&&!temporary){
    fencedCode(text).forEach(({code,language},i)=>{
      bubble.append(copyButton('复制代码 '+(i+1)+(language?' · '+language:''),code));
    });
  }
  searchable.add(bubble);
  if(follow&&!finding)scrollToLatest();
  return bubble;
}
function attachmentStatus(text=''){
  $('attachment-status').textContent=text;
  $('attachment-status').hidden=!text;
}
function updateToolStatus(){
  // While sending, keep the submitted turn's status even if the next memory changes.
  if(busy||!cfg)return;
  const {tools,protocol}=cfg.settings;
  const memory=$('memory-enabled').checked&&selectedMemory();
  let label='工具已关闭';
  if(tools&&protocol==='demo')label='离线演示不使用模型工具，/time 需确认';
  else if(tools&&!['chat','responses','anthropic'].includes(protocol))label='当前接口不支持工具';
  else if(tools){
    const reason=selection?(memory?'附件和记忆':'附件'):memory?'记忆':'';
    label=reason?'本轮含'+reason+'，工具暂停':'工具可用，执行前需确认';
  }
  const hint=$('tool-status');
  if(hint.textContent!==label)hint.textContent=label;
}
const viewer=$('image-viewer'),openImage=$('open-image'),imageScroll=$('image-scroll');
function imageSizeMode(original){
  imageScroll.dataset.size=original?'original':'fit';
  $('image-scale').textContent=original?'适配窗口':'原始尺寸';
  imageScroll.scrollLeft=imageScroll.scrollTop=0;
}
function closeImage(restore=true){
  if(!viewer.open)return;
  viewer.close();
  $('image-full').removeAttribute('src');
  if(restore)openImage.focus({preventScroll:true});
}
openImage.onclick=()=>{
  if(viewer.open||openImage.hidden||!selection?.preview)return;
  imageSizeMode(false);
  $('image-full').src=selection.preview;
  viewer.showModal();
};
$('image-scale').onclick=()=>imageSizeMode(imageScroll.dataset.size!=='original');
$('image-close').onclick=()=>closeImage();
viewer.oncancel=e=>{e.preventDefault();closeImage();};
viewer.onkeydown=e=>{
  if(e.key!=='Escape')return;
  e.preventDefault();e.stopPropagation();
  if(!e.isComposing&&e.keyCode!==229&&!e.repeat)closeImage();
};
function showAttachments(){
  closeImage(false);
  updateToolStatus();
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
  const local=typeof selection?.preview==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(selection.preview);
  $('image-unavailable').hidden=!selection?.previewUnavailable;
  openImage.hidden=preview.hidden=!local;
  if(local)preview.src=selection.preview;else preview.removeAttribute?.('src');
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
  if(busy||picking||pdfDraft){attachmentStatus('请等当前操作完成后再添加图片。');return 0;}
  if(selection){attachmentStatus('已选有附件。请先移除，再添加图片。');return 0;}
  attachmentStatus('正在读取图片…');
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
  $('export-chat').disabled=busy||picking||Boolean(pdfDraft)||Boolean(activePaste);
  for(const id of ['send','capture','pick-attachments','pick-pdf','clear-attachments','reset'])$(id).disabled=busy||picking||Boolean(pdfDraft);
  if(activePaste && activePaste===attachmentVersion)$('reset').disabled=$('send').disabled=true;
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
async function removeAttachments(){
  if(!selection||busy||picking||pdfDraft)return;
  picking=true;composerButtons();
  try{
    await bridge.clearAttachments(selection.id);
    selection=null;showAttachments();attachmentStatus();
  }catch(e){attachmentStatus(alertText(e));return;}
  finally{picking=false;composerButtons();}
  // The preview disappeared. Do not move focus away from a newly selected control.
  const active=document.activeElement;
  if(!active||active===document.body||active===$('pdf-preview')||active===$('clear-attachments')){
    $('pick-attachments').focus({preventScroll:true});
  }
}
$('clear-attachments').onclick=removeAttachments;
$('attachment-preview').onkeydown=e=>{
  if(e.key!=='Escape'||e.isComposing||e.keyCode===229||e.repeat||$('clear-attachments').disabled)return;
  e.preventDefault();
  return removeAttachments();
};
function status(){
  updateToolStatus();
  if(!cfg)return;
  $('offline-recovery').hidden=!cfg.settingsRecovery;
  $('persona-paused').hidden=!cfg.personaPaused;
  $('connection').textContent=window.luceConnectionLabel(cfg.settings);
}
let wide=false;
function showChat(){
  let opened=true;
  if($('workspace').hidden){
    $('workspace').hidden=false;
    opened=Promise.resolve(bridge.layout(true)).then(()=>true,err=>{
      $('workspace').hidden=true;windowError(err);return false;
    });
  }
  applyChatFont();
  updateLatest();
  $('message').focus();
  return opened;
}
$('resize-chat').onclick=async()=>{
  try{
    await bridge.layout(wide?true:'wide');
    wide=!wide;
    $('resize-chat').textContent=wide?'还原':'放大';
    $('message').focus();
  }catch(err){windowError(err);}
};
$('chat-toggle').onclick=showChat;
bridge.onShowChat(showChat);
$('settings-toggle').onclick=()=>bridge.openSettings().catch(windowError);
$('repair-connection').onclick=$('settings-toggle').onclick;
$('close').onclick=()=>{closeFind(false);attachmentVersion++;attachmentStatus();$('workspace').hidden=true;wide=false;$('resize-chat').textContent='放大';Promise.resolve(bridge.layout(false)).catch(windowError);$('sprite').focus();};
$('reset').onclick=async()=>{
  if(busy||picking||pdfDraft||(activePaste&&activePaste===attachmentVersion))return;
  const messages=$('messages');
  const hasTurns=Array.from(messages.children).some(node=>searchable.has(node))||
    messages.querySelectorAll('.attachment-turn').length>0;
  picking=true;composerButtons();
  try{
    if(!await bridge.reset(hasTurns))return;
    attachmentVersion++;
    selection=null;showAttachments();attachmentStatus();closeFind(false);
    messages.replaceChildren();line('好，重新开始。','assistant');animation('review');
  }catch(e){line(alertText(e),'error');}
  finally{picking=false;composerButtons();}
};
let partial=null;
function keepInterrupted(reason,follow){
  if(!partial)return;
  // Keep the temporary turn only until the next send. Never promote it to a completed reply.
  const status=document.createElement('small');
  status.className='interrupted';
  status.textContent=reason+' · 回复未完成，不进入上下文，下次发送时移除。';
  partial.append(status);
  partial=null;
  if(follow&&!finding)scrollToLatest();
}
bridge.onDelta(delta=>{
  if(!busy)return;
  const follow=nearBottom();
  if(!partial)partial=line('','assistant',true,false);
  partial.textContent+=delta;
  if(follow&&!finding)scrollToLatest();else updateLatest();
});
$('stop').onclick=()=>bridge.stop().catch(e=>attachmentStatus(alertText(e)));
let memoryItems=[];
const memoryFilter=$('memory-filter'),memoryList=$('memory-id');
function matchesMemory(entry){
  return entry.text.includes(memoryFilter.value);
}
function selectedMemory(){
  const id=memoryList.value;
  return id&&memoryItems.some(entry=>entry.id===id&&matchesMemory(entry))?id:'';
}
function refreshMemoryChoice(){
  $('forget').disabled=!selectedMemory();
  updateToolStatus();
}
function filterMemories(){
  // Once hidden, a selection stays cleared even when the filter is removed.
  const selected=selectedMemory();
  const matches=memoryItems.filter(matchesMemory);
  memoryList.replaceChildren();
  for(const entry of [{id:'',text:'本轮不使用记忆'},...matches]){
    const opt=document.createElement('option');opt.value=entry.id;opt.textContent=entry.text;memoryList.append(opt);
  }
  memoryList.value=selected;
  $('memory-count').textContent=matches.length+' / '+memoryItems.length+' 条';
  $('memory-clear').disabled=!memoryFilter.value;
  refreshMemoryChoice();
}
memoryFilter.oninput=filterMemories;
$('memory-clear').onclick=()=>{
  memoryFilter.value='';
  filterMemories();
  memoryFilter.focus();
};
function displayMemories(data){
  $('memory-enabled').checked=data.enabled;
  memoryItems=data.items;
  memoryList.value='';
  filterMemories();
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
memoryList.onchange=refreshMemoryChoice;
$('memory-enabled').onchange=()=>changeMemory('enable',$('memory-enabled').checked);
$('remember').onclick=()=>changeMemory('remember',$('memory-input').value);
$('forget').onclick=()=>{
  const id=selectedMemory();
  if(id)return changeMemory('forget',id);
};
let retainedDraft=false;
$('send-form').onsubmit=async e=>{
  e.preventDefault();
  const input=$('message'),draft=input.value,text=draft.trim(),batch=selection;
  if(!text||busy||picking||pdfDraft||(activePaste && activePaste===attachmentVersion))return;
  const memoryId=$('memory-enabled').checked?selectedMemory():'';
  updateToolStatus();
  attachmentVersion++;
  busy=true;partial=null;$('stop').hidden=false;$('send').hidden=true;composerButtons();attachmentStatus();
  for(const turn of $('messages').querySelectorAll('.attachment-turn'))turn.remove();
  let sentBubble;
  const targetRevision=cfg?.targetRevision??0;
  const guarded=retainedDraft;
  if(!batch&&!memoryId&&!guarded){input.value='';sentBubble=line(text,'user');}
  else input.readOnly=true;
  try{
    const out=await bridge.chat(text,batch?.id,{targetRevision,retainedDraft:guarded,memoryId,withHistory:$('with-history').checked!==false});
    // Measure before removing the streaming bubble changes the scroll range.
    const follow=nearBottom();
    if(out.stopped){
      keepInterrupted('已停止',follow);
      selection=null;showAttachments();attachmentStatus('已停止，本轮不会进入后续对话。');return;
    }
    if(partial){partial.remove();partial=null;}
    if(out.cancelled)return;
    if(guarded){
      retainedDraft=false;
      input.value='';
      if(!batch&&!memoryId)sentBubble=line(text,'user',false,false);
    }
    if(batch||memoryId){
      input.value='';selection=null;showAttachments();
      line(text,'user',true,false);
    }
    // Only verified complete, ordinary turns receive an export ID from main.
    const reply=showReply(out.text,Boolean(batch||memoryId),follow,Boolean(out.exportId));
    if(sentBubble&&out.exportId)exportPairs.set(reply,{question:sentBubble,id:out.exportId});
  }catch(err){
    const follow=nearBottom();
    keepInterrupted('已中断',false);
    if(batch){
      await bridge.clearAttachments(batch.id).catch(()=>{});
      selection=null;showAttachments();
    }
    // Keep a newer draft intact and never resend automatically.
    if(sentBubble&&input.value===''){
      input.value=draft;sentBubble.remove();
      if(targetRevision!==(cfg?.targetRevision??0))retainedDraft=true;
      attachmentStatus('发送失败，原消息已放回输入框，请手动重试。');
    }
    line(alertText(err),'error',false,follow);
  }finally{partial?.remove();partial=null;memoryList.value='';$('stop').hidden=true;$('send').hidden=false;busy=false;input.readOnly=false;composerButtons();refreshMemoryChoice();
    refreshFind();
    updateLatest();
    const active=document.activeElement;
    if(!active||active===document.body||active===$('stop')||active===$('send'))input.focus({preventScroll:true});
  }
};
const composer=$('message');
composer.addEventListener('input',()=>{if(!composer.value)retainedDraft=false;});
let composing=false;
composer.addEventListener('compositionstart',()=>{composing=true;});
composer.addEventListener('compositionend',()=>{composing=false;});
composer.addEventListener('blur',()=>{composing=false;});
composer.onkeydown=e=>{
  // Some IMEs finish composition before the confirming keydown and report 229.
  if(e.key!=='Enter'||e.shiftKey||e.altKey||e.metaKey||composing||e.isComposing||e.keyCode===229)return;
  // Before the saved preference arrives, never send on a possible newline.
  if(!cfg||(cfg.settings.sendKey==='ctrl-enter'&&!e.ctrlKey))return;
  e.preventDefault();
  if(!e.repeat)$('send-form').requestSubmit();
};
// Keep a visible character in place even when a long paragraph rewraps.
function readingAnchor(list){
  const top=list.getBoundingClientRect().top;
  const range=document.createRange();
  function measure(node,index){
    range.setStart(node,index);
    range.setEnd(node,index+1);
    return range.getBoundingClientRect().top-top;
  }
  if(hit){
    const y=measure(hit.node,hit.offset);
    if(y>=0&&y<list.clientHeight)return ()=>measure(hit.node,hit.offset)-y;
  }
  for(const bubble of list.children){
    const rect=bubble.getBoundingClientRect();
    if(rect.bottom<=top)continue;
    if(rect.top>=top+list.clientHeight)break;
    const node=bubble.firstChild;
    if(rect.top>=top||!node?.data)return ()=>bubble.getBoundingClientRect().top-rect.top;
    let lo=0,hi=node.data.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(measure(node,mid)<0)lo=mid+1;
      else hi=mid;
    }
    const y=measure(node,lo);
    return ()=>measure(node,lo)-y;
  }
}
function applyChatFont(){
  const panel=$('workspace'),list=$('messages');
  const size=String(cfg?.settings.chatFontSize??14);
  // A collapsed chat has no layout to measure. Apply on reopening.
  if(panel.dataset.chatFont===size||(panel.hidden&&panel.dataset.chatFont))return;
  const visible=list.clientHeight>0;
  const follow=visible&&!finding&&nearBottom();
  const shift=visible&&!follow?readingAnchor(list):null;
  panel.dataset.chatFont=size;
  if(follow)scrollToLatest();
  else if(shift)list.scrollTop+=shift();
  if(visible)updateLatest();
}
function applyConfig(config){
  const wasReduced=motionReduced();
  cfg=config;
  if(customPet){
    customPet.motion=customFrames(customPet.cells,originalMotion,cfg.settings.frameTimes);
    queuePaint();
  }
  applyChatFont();
  const hint='最小化后可点击任务栏中的 Luce 恢复'+
    (cfg.activeShortcut?'，或按 '+cfg.activeShortcut+' 唤起聊天':'');
  $('min').title=hint;
  $('min').ariaLabel=hint;
  const ctrl=cfg.settings.sendKey==='ctrl-enter';
  $('send').title=ctrl?'Ctrl+Enter 发送，Enter 换行':'Enter 发送，Shift+Enter 换行';
  $('send').setAttribute?.('aria-keyshortcuts',ctrl?'Control+Enter':'Enter');
  if(wasReduced!==motionReduced())resetMotion();
}
let shortcutNotice=null;
bridge.onConfig(config=>{
  if(shortcutNotice&&!config.shortcutWarning){
    shortcutNotice.remove();
    shortcutNotice=null;
    updateLatest();
  }
  applyConfig(config);
  if(!cfg.settings.followCursor)gaze=-1;
  if(cfg.clearedChat){
    retainedDraft=Boolean(composer.value.trim());
    $('export-result').hidden=true;
    // Both the staged attachment and the one-turn memory choice belong to the old target.
    const expiredImage=selection?.files.some(file=>file.kind==='image');
    memoryList.value='';refreshMemoryChoice();
    attachmentVersion++;closePdf();composerButtons();selection=null;showAttachments();
    attachmentStatus(expiredImage?'发送目标已变，原图片已失效。如需发送，请重新选择图片。':'');
    closeFind(false);$('messages').replaceChildren();updateLatest();
  }
  status();
});
bridge.config().then(v=>{applyConfig(v);status();line('你好，我是 Luce。可以先用离线演示，或到设置接入自己的模型。','assistant');if(v.shortcutWarning)shortcutNotice=line(v.shortcutWarning+' 可在设置中重试。','error');}).catch(e=>line(alertText(e),'error'));
