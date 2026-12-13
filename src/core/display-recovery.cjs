'use strict';

// The pet stays on the left even with chat open. Use the draggable part
// of .bar (excluding its two buttons), in Electron's logical coordinates.
function recoveryPosition(bounds,displays){
  const {x,y,width,height}=bounds;
  const left=x+32, top=y+4;
  let best=null, distance=Infinity;
  for(const {workArea:a} of displays){
    if(!a||a.width<=0||a.height<=0)continue;
    const right=a.x+a.width, bottom=a.y+a.height;
    const visibleWidth=Math.min(right,left+116)-Math.max(a.x,left);
    const visibleHeight=Math.min(bottom,top+28)-Math.max(a.y,top);
    if(visibleWidth>=32&&visibleHeight>=12)return null;

    // Pick the smallest move to a work area, keeping the pet at the
    // top left if the expanded window is larger than that area.
    const px=Math.max(a.x,Math.min(x,right-width));
    const py=Math.max(a.y,Math.min(y,bottom-height));
    const d=(px-x)**2+(py-y)**2;
    if(d<distance){best={x:px,y:py};distance=d;}
  }
  return best;
}

function watchPetDisplays(win,screen,{clock=globalThis,platform=process.platform,onDragEnd}={}){
  const events=['display-added','display-removed','display-metrics-changed'];
  let dragging=false, pending=false, timer;
  function schedule(){
    clock.clearTimeout(timer);
    if(!pending||dragging)return;
    timer=clock.setTimeout(()=>{
      if(dragging||win.isDestroyed()||win.isMinimized())return;
      const displays=screen.getAllDisplays();
      if(!displays.some(d=>d.workArea?.width>0&&d.workArea.height>0))return;
      pending=false;
      const target=recoveryPosition(win.getBounds(),displays);
      if(target)win.setPosition(target.x,target.y,false);
    },250);
  }
  function changed(){pending=true;schedule();}
  function begin(){dragging=true;clock.clearTimeout(timer);}
  function end(){
    if(!dragging)return;
    dragging=false;
    schedule();
    onDragEnd?.();
  }
  // Windows native move loop includes pauses and drags ending without a move.
  if(platform==='win32'&&win.hookWindowMessage){
    win.hookWindowMessage(0x0231,begin); // WM_ENTERSIZEMOVE
    win.hookWindowMessage(0x0232,end);   // WM_EXITSIZEMOVE
  }else{
    win.on('will-move',begin);
    win.on('moved',end);
  }
  for(const event of events)screen.on(event,changed);
  win.on('restore',schedule);
  win.once('closed',()=>{
    clock.clearTimeout(timer);
    for(const event of events)screen.removeListener(event,changed);
  });
}

module.exports={watchPetDisplays,recoveryPosition};
