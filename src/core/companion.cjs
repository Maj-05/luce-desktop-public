'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
function companion(dir,emit,now=Date.now,clock=globalThis){
  let alarm=null,handle,points=0,last=-Infinity,writes=Promise.resolve();
  const file=path.join(dir,'bond.json');
  const status=()=>({points,alarm});
  function earn(amount){
    points=Math.min(999,points+amount);
    writes=writes.then(async()=>{
      await fs.mkdir(dir,{recursive:true});
      await fs.writeFile(file+'.next',JSON.stringify({points}),{mode:0o600});
      await fs.rename(file+'.next',file);
    }).catch(()=>emit('好感度暂时无法保存。'));
  }
  function tick(current){
    if(current!==alarm)return;
    const left=alarm.end-now();
    if(left>0){handle=clock.setTimeout(()=>tick(current),Math.min(left,15000));return;}
    const {name,focus}=alarm;
    alarm=null;
    if(focus)earn(5);
    emit(name+(focus?'完成，好感 +5，休息一下吧！':'，时间到！'));
  }
  return {
    async load(){
      try{
        const data=JSON.parse(await fs.readFile(file,'utf8'));
        if(Number.isInteger(data.points)&&data.points>=0&&data.points<=999)points=data.points;
      }catch{}
    },
    status,
    start(minutes,name,focus){
      if(alarm)throw Error('请先结束当前计时。');
      if(!Number.isInteger(minutes)||minutes<1||minutes>180||typeof name!=='string'||name.length>40)
        throw Error('请设置 1 至 180 分钟，提醒最多 40 字。');
      alarm={end:now()+minutes*60000,name:focus?'专注':name.trim()||'休息',focus:!!focus};
      tick(alarm);return status();
    },
    pause(){
      if(!alarm||alarm.remaining!=null)return status();
      clock.clearTimeout(handle);
      const {end,name,focus}=alarm;
      const remaining=end-now();
      if(remaining<=0)tick(alarm);
      else alarm={name,focus,remaining};
      return status();
    },
    resume(){
      if(alarm?.remaining==null)return status();
      const {remaining,name,focus}=alarm;
      alarm={name,focus,end:now()+remaining};
      tick(alarm);
      return status();
    },
    stop(){clock.clearTimeout(handle);alarm=null;return status();},
    greet(){
      if(now()-last<60000)return false;
      last=now();earn(1);return status();
    },
    flush:()=>writes
  };
}
module.exports={companion};
