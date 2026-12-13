'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const path=require('node:path');
const {Worker}=require('node:worker_threads');
const {randomUUID}=require('node:crypto');
const {LIMIT}=require('./pet-png.cjs');

async function inspect(file) {
  if(path.extname(file).toLowerCase()!=='.png' || /^(?:\\\\|\/\/)/.test(file))throw Error('请选择本机的 PNG 文件。');
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.size>LIMIT||stat.size<45)throw Error('请选择 8 MiB 以内的普通 PNG 文件。');
  const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  let bytes;
  try {
    const actual=await handle.stat();
    if(!actual.isFile()||actual.size!==stat.size)throw Error('所选文件已变更，请重新选择。');
    bytes=Buffer.alloc(stat.size);let offset=0;
    while(offset<bytes.length){
      const r=await handle.read(bytes,offset,bytes.length-offset,offset);
      if(!r.bytesRead)throw Error('所选文件读取不完整。');
      offset+=r.bytesRead;
    }
  }finally{await handle.close();}
  return new Promise((resolve,reject)=>{
    const worker=new Worker(require.resolve('./pet-png.cjs').replace(/([/\\\\]app\.asar)([/\\\\])/,'$1.unpacked$2'),{workerData:{petPng:bytes},resourceLimits:{maxOldGenerationSizeMb:64}});
    const timer=setTimeout(()=>{reject(Error('图片处理超时，请简化画面。'));void worker.terminate();},8000);
    worker.once('message',r=>r.error?reject(Error(r.error)):resolve({bytes:Buffer.from(r.bytes),cells:r.cells}));
    worker.once('error',()=>reject(Error('图片处理失败。')));
    worker.once('exit',()=>{clearTimeout(timer);reject(Error('图片处理已结束。'));});
  });
}
function petStore(dir){
  const file=path.join(dir,'custom-pet.png');
  let current=null, draft=null;
  const view=p=>p?{cells:p.cells,src:'data:image/png;base64,'+p.bytes.toString('base64')}:null;
  return {
    async load(){try{current=await inspect(file);}catch{current=null;}},
    current:()=>view(current),
    appliedPng:()=>current?Buffer.from(current.bytes):null,
    discard(){draft=null;},
    stage(p){draft={...p,id:randomUUID()};return {...view(p),id:draft.id};},
    async apply(id){
      if(!draft||draft.id!==id)throw Error('预览已过期，请重新选择。');
      const p=draft, tmp=path.join(dir,'custom-pet-'+randomUUID()+'.tmp');
      await fs.mkdir(dir,{recursive:true});
      try{await fs.writeFile(tmp,p.bytes,{flag:'wx',mode:0o600});await fs.rename(tmp,file);}
      finally{await fs.rm(tmp,{force:true}).catch(()=>{});}
      current=p;draft=null;
    },
    async restore(){await fs.rm(file,{force:true});current=null;draft=null;}
  };
}
module.exports={inspect,petStore};
