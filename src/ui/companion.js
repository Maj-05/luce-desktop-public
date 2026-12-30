'use strict';
(()=>{
  if(!bridge.buddy)return;
  const panel=$('companion'),status=$('buddy-status'),clock=$('clock'),hold=$('dictate');
  let tick,toastTimer,recording=false,held=false;
  function feedback(text){
    status.textContent=text;
    if(panel.open)return;
    const toast=$('pet-toast');
    toast.textContent=text;toast.hidden=false;
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>{toast.hidden=true;},4200);
  }
  function fail(err){feedback(alertText(err));}
  const pause=$('timer-pause');
  let pending=false,current=null;
  function controls(){
    $('focus-start').disabled=$('remind-start').disabled=pending||!!current;
    pause.disabled=$('timer-stop').disabled=pending||!current;
    pause.textContent=current?.remaining!=null?'继续':'暂停';
  }
  function update({points,alarm}){
    current=alarm;
    controls();
    $('bond').textContent=(points>=30?'挚友':points>=10?'熟悉':'初识')+' · 好感 '+points;
    $('bond-meter').value=Math.min(points,30);
    $('celebrate').disabled=points<10;
    const paused=alarm?.remaining!=null;
    clearInterval(tick);
    function renderClock(){
      const left=Math.max(0,Math.ceil((alarm.remaining??(alarm.end-Date.now()))/1000));
      const text=Math.floor(left/60)+':'+String(left%60).padStart(2,'0');
      clock.textContent=alarm.name+(paused?' · 已暂停 · ':' · ')+text;
      $('buddy-toggle').textContent=paused?'已暂停':text;
    }
    if(alarm){renderClock();if(!paused)tick=setInterval(renderClock,1000);}
    else{clock.textContent='尚未计时';$('buddy-toggle').textContent='陪伴';}
  }
  const sync=()=>bridge.buddy('status').then(update).catch(fail);
  bridge.onNotice(text=>{feedback(text);sync();});
  $('buddy-toggle').onclick=async()=>{
    if(!await showChat()||panel.open)return;
    panel.showModal();
    sync();listArchives().catch(fail);
  };
  $('buddy-close').onclick=()=>panel.close();
  $('focus-start').onclick=()=>timer(25,'专注',true);
  $('remind-start').onclick=()=>timer(Number($('minutes').value),$('reminder').value,false);
  function timer(minutes,name,focus){
    return changeTimer('start','计时中，关闭此面板后仍会提醒。',{minutes,name,focus});
  }
  async function changeTimer(action,message,arg){
    if(pending)return;
    pending=true;
    controls();
    try{
      const data=await bridge.buddy(action,arg);
      update(data);
      if(data.alarm||action==='stop')feedback(message);
    }catch(err){fail(err);}
    finally{pending=false;controls();}
  }
  pause.onclick=event=>{
    if(event.detail>1)return;
    if(current?.remaining!=null)return changeTimer('resume','已继续计时。');
    return changeTimer('pause','已暂停，点击继续恢复计时。');
  };
  $('timer-stop').onclick=()=>changeTimer('stop','计时已取消。');
  $('sprite').addEventListener('click',event=>{
    if(!event.isTrusted||busy)return;
    bridge.buddy('greet').then(data=>{
      if(!data)return;
      update(data);feedback(data.points>=30?'老朋友，今天也一起加油！':'收到你的招呼，好感 +1');
    }).catch(fail);
  });
  $('celebrate').onclick=()=>{
    panel.close();animation('jumping',true);
    if(!motionReduced())setTimeout(()=>{if(!busy&&state==='idle')animation('waving',true);},1100);
    feedback('一起击掌！');
  };
  async function listArchives(){
    const list=$('archive-list');
    const rows=await bridge.archive('list');
    list.replaceChildren();
    for(const row of rows){
      const option=document.createElement('option');option.textContent=row.name;option.value=row.id;list.append(option);
    }
    $('archive-open').disabled=$('archive-delete').disabled=!rows.length;
  }
  $('archive-save').onclick=async()=>{
    try{
      const visible=new Set($('messages').children),ids=[];
      for(const node of visible){
        const pair=exportPairs.get(node);
        if(pair&&visible.has(pair.question))ids.push(pair.id);
      }
      await bridge.archive('add',$('archive-name').value,ids);
      $('archive-name').value='';await listArchives();feedback('已加密保存普通问答。');
    }catch(err){fail(err);}
  };
  $('archive-delete').onclick=async()=>{
    const id=$('archive-list').value;
    if(!id||!window.confirm('永久删除所选本机存档？'))return;
    try{await bridge.archive('delete',id);await listArchives();feedback('已删除存档。');}catch(err){fail(err);}
  };
  $('archive-open').onclick=async()=>{
    if(busy||picking||activePaste||selection||pdfDraft)return feedback('请先完成当前操作并移除待发送附件。');
    picking=true;composerButtons();
    try{
      const result=await bridge.archive('restore',$('archive-list').value);
      if(!result||result.targetRevision!==cfg.targetRevision)return;
      closeFind(false);$('messages').replaceChildren();
      memoryList.value='';refreshMemoryChoice();attachmentStatus();
      for(const {question,answer,exportId} of result.rows){
        const user=line(question,'user',false,false);
        const reply=showReply(answer,false,false,true);
        exportPairs.set(reply,{question:user,id:exportId});
      }
      panel.close();scrollToLatest();composer.focus();
    }catch(err){fail(err);}
    finally{picking=false;composerButtons();}
  };
  async function startVoice(e){
    if(!e.isTrusted||recording||busy||picking)return;
    const revision=cfg?.targetRevision;
    recording=held=true;
    hold.textContent='松开结束';
    feedback('正在准备麦克风，请等「正在听」出现…');
    try{
      const text=await bridge.buddy('listen');
      if(!text)return feedback('未识别到语音，请按住重试。');
      const draft=composer.value+(composer.value?' ':'')+text;
      if(draft.length>6000)return feedback('加入后将超出输入上限，原草稿已保留。');
      composer.value=draft;
      if(cfg?.targetRevision!==revision)retainedDraft=true;
      panel.close();composer.focus();feedback('文字已加入草稿，请核对后发送。');
    }catch(err){fail(err);}
    finally{recording=held=false;hold.textContent='按住说话';}
  }
  function release(){
    if(!held)return;
    held=false;hold.textContent='识别中…';
    bridge.buddy('release').catch(fail);
  }
  hold.onpointerdown=e=>{
    if(e.button!==0||!e.isTrusted)return;
    hold.setPointerCapture(e.pointerId);startVoice(e);
  };
  hold.onpointerup=hold.onpointercancel=hold.onlostpointercapture=release;
  hold.onkeydown=e=>{
    if(e.code==='Space'){e.preventDefault();if(!e.repeat)startVoice(e);}
  };
  hold.onkeyup=e=>{if(e.code==='Space')release();};
  hold.onblur=release;
  window.addEventListener('blur',release);
  panel.onclose=()=>{if(recording)bridge.buddy('cancel').catch(fail);};
  $('read-aloud').onclick=()=>{
    const pair=exportPairs.get($('messages').children[$('messages').children.length-1]);
    if(!pair)return feedback('最近一条需为完整普通回复。');
    bridge.buddy('read',pair.id).then(()=>feedback('正在本机朗读…')).catch(fail);
  };
  $('voice-stop').onclick=()=>bridge.buddy('cancel').then(()=>feedback('语音已停止。')).catch(fail);
})();
