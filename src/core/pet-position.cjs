'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {readBoundedFile}=require('./attachments.cjs');
const {recoveryPosition}=require('./display-recovery.cjs');

function valid(n){return Number.isInteger(n)&&Math.abs(n)<=1_000_000;}

function petPosition(directory){
  const file=path.join(directory,'pet-position.json');
  let last=null;
  async function restore(screen,size){
    try{
      const {x,y}=JSON.parse(await readBoundedFile(file,'桌宠位置',128));
      if(!valid(x)||!valid(y))return null;
      const displays=screen.getAllDisplays().filter(d=>d.workArea?.width>0&&d.workArea.height>0);
      if(!displays.length)return null;
      last={x,y};
      return recoveryPosition({x,y,...size},displays)||last;
    }catch{return null;}
  }
  // A tiny synchronous write at drag end cannot race a later opt-out or quit.
  function remember(win){
    if(!win||win.isDestroyed()||win.isMinimized())return;
    const {x,y}=win.getBounds();
    if(!valid(x)||!valid(y)||(x===last?.x&&y===last?.y))return;
    const next={x,y};
    // A crash between write and rename must not consume the next drag.
    fs.rmSync(file+'.next',{force:true});
    try{
      fs.writeFileSync(file+'.next',JSON.stringify(next),{flag:'wx',mode:0o600});
      fs.renameSync(file+'.next',file);
      last=next;
    }catch(err){
      fs.rmSync(file+'.next',{force:true});
      throw err;
    }
  }
  function clear(){
    last=null;
    fs.rmSync(file+'.next',{force:true});
    fs.rmSync(file,{force:true});
  }
  return {restore,remember,clear};
}
module.exports={petPosition};
