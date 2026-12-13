'use strict';
(() => {
  const get=id=>document.getElementById(id), api=window.luceSettings;
  const canvas=get('skin-canvas'), selector=get('skin-action'), status=get('skin-status');
  let selected=null, active=false, image=null, sequence=0, busy=true, frameId;
  function buttons(){
    get('skin-pick').disabled=busy;get('skin-template').disabled=busy;
    get('skin-backup').disabled=busy||!active;
    get('skin-apply').disabled=busy||!selected?.id;get('skin-restore').disabled=busy||!active;
  }
  const media=matchMedia('(prefers-reduced-motion: reduce)');
  const reduceMotion=get('reduce-motion');
  reduceMotion.onchange=animate;
  media.addEventListener?.('change',animate);
  const delay=get('frame-time'),reverse=get('frame-reverse');
  function syncFrames(){
    const row=selector.selectedIndex;
    const source=selected?.cells[row]?.length?row:0;
    const value=typeof frameTimes==='object'?frameTimes[source]||0:0;
    delay.value=String(Math.abs(value));reverse.checked=value<0;
    get('frame-editor').hidden=row>8||!selected?.cells[row]?.length;
    animate();
  }
  window.refreshFrames=syncFrames;
  delay.onchange=reverse.onchange=event=>{
    const row=selector.selectedIndex;
    if(row>8||!selected?.cells[row]?.length)return;
    if(event.target===reverse&&!Number(delay.value))delay.value='160';
    if(!Number(delay.value)){delete frameTimes[row];reverse.checked=false;}
    else frameTimes[row]=Number(delay.value)*(reverse.checked?-1:1);
    edited();animate();
  };
  function animate(){
    cancelAnimationFrame(frameId);
    if(!image||!selected)return;
    const row=selector.selectedIndex;
    const cols=selected.cells[row], source=cols.length?row:0, frames=selected.cells[source];
    get('skin-frames').textContent=cols.length?'已绘制列：'+cols.map(i=>i+1).join('、'):'此行为空，预览待机。';
    const start=performance.now(), reduced=media.matches||reduceMotion.checked;
    function draw(now){
      const ms=Number(delay.value);
      const step=Math.floor((now-start)/(ms||160))%frames.length;
      const col=frames[reverse.checked?frames.length-1-step:step];
      const ctx=canvas.getContext('2d');
      ctx.clearRect(0,0,192,208);ctx.drawImage(image,col*192,source*208,192,208,0,0,192,208);
      if(frames.length>1&&!reduced)frameId=requestAnimationFrame(draw);
    }
    draw(start);
  }
  function summarize(cells){
    const drawn=[],fallback=[];
    // Rows 1–8 are actions. The last two rows hold individual gaze directions.
    for(let row=1;row<=8;row++){
      const name=selector.options[row].textContent;
      const count=cells[row].length;
      if(count)drawn.push(name+' '+count+' 帧');
      else fallback.push(name);
    }
    const directions=cells[9].length+cells[10].length;
    const lines=['待机有效（第 '+cells[0].map(i=>i+1).join('、')+' 格），可以使用。'];
    if(drawn.length)lines.push('已绘动作有'+drawn.join('、')+'。');
    if(fallback.length)lines.push(fallback.join('、')+'将使用待机。');
    lines.push('注视方向已绘 '+directions+' / 16。');
    return lines.join('\n');
  }
  async function preview(pet){
    const rev=++sequence, img=pet?new Image():null;
    if(img){img.src=pet.src;await img.decode();}
    if(rev!==sequence)return;
    image=img;selected=pet;get('skin-preview').hidden=!pet;
    get('skin-summary').textContent=pet?summarize(pet.cells):'';
    selector.selectedIndex=0;syncFrames();
  }
  async function act(fn,guidance=''){
    if(busy)return;
    busy=true;buttons();
    try{await fn();}catch(e){status.textContent=String(e.message||e).replace(/^.*?Error:\s*/,'').slice(0,200)+guidance;}
    finally{busy=false;buttons();}
  }
  get('skin-template').onclick=()=>act(async()=>{if(await api.saveTemplate())status.textContent='已保存透明空白模板。用绘图软件打开，在待机行前 6 格之一画一帧，导出透明 PNG 后点「选择本机 PNG」。';});
  get('skin-pick').onclick=()=>act(async()=>{
    const pet=await api.pickSkin();if(!pet)return;
    await preview(pet);status.textContent='请检查预览，点「应用此桌宠」立即生效。';
  },' 可从「保存空白模板」重新开始：保留 1536 × 2288 像素画布，在待机行前 6 格之一画一帧，导出透明 PNG 后重新选择。'+(selected?' 当前显示的是之前的预览，不是本次图片。':''));
  get('skin-apply').onclick=()=>act(async()=>{
    await api.applySkin(selected.id);active=true;selected={...selected,id:null};status.textContent='自绘桌宠已应用，重启后继续使用。';
  });
  get('skin-backup').onclick=()=>act(async()=>{
    if(await api.backupSkin())status.textContent='已备份正在使用的自绘图，不含待应用预览。换机后可用「选择本机 PNG」导入。';
  });
  get('skin-restore').onclick=()=>act(async()=>{
    await api.restoreSkin();active=false;await preview(null);status.textContent='已恢复默认 Luce。';
  });
  selector.onchange=syncFrames;
  api.skin().then(async p=>{active=Boolean(p);await preview(p);})
    .catch(()=>{status.textContent='无法载入已保存的桌宠。';}).finally(()=>{busy=false;buttons();});
})();
