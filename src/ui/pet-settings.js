'use strict';
(() => {
  const get=id=>document.getElementById(id), api=window.luceSettings;
  const canvas=get('skin-canvas'), selector=get('skin-action'), status=get('skin-status');
  let selected=null, active=false, image=null, sequence=0, busy=true, frameId;
  function buttons(){
    get('skin-pick').disabled=busy;get('skin-template').disabled=busy;
    get('skin-apply').disabled=busy||!selected?.id;get('skin-restore').disabled=busy||!active;
  }
  function animate(){
    cancelAnimationFrame(frameId);
    if(!image||!selected)return;
    const row=selector.selectedIndex;
    const cols=selected.cells[row], source=cols.length?row:0, frames=selected.cells[source];
    get('skin-frames').textContent=cols.length?'已绘制列：'+cols.map(i=>i+1).join('、'):'此行为空，预览待机。';
    const start=performance.now(), reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    function draw(now){
      const col=frames[Math.floor((now-start)/160)%frames.length];
      const ctx=canvas.getContext('2d');
      ctx.clearRect(0,0,192,208);ctx.drawImage(image,col*192,source*208,192,208,0,0,192,208);
      if(frames.length>1&&!reduced)frameId=requestAnimationFrame(draw);
    }
    draw(start);
  }
  async function preview(pet){
    const rev=++sequence, img=pet?new Image():null;
    if(img){img.src=pet.src;await img.decode();}
    if(rev!==sequence)return;
    image=img;selected=pet;get('skin-preview').hidden=!pet;
    selector.selectedIndex=0;animate();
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
  get('skin-restore').onclick=()=>act(async()=>{
    await api.restoreSkin();active=false;await preview(null);status.textContent='已恢复默认 Luce。';
  });
  selector.onchange=animate;
  api.skin().then(async p=>{active=Boolean(p);await preview(p);})
    .catch(()=>{status.textContent='无法载入已保存的桌宠。';}).finally(()=>{busy=false;buttons();});
})();
