'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {binding,checkedPersona}=require('./settings.cjs');

// A single writer keeps encrypted local snapshots independent of settings.json.
function collection(dir,seal,open){
  const file=path.join(dir,'collections.dat');
  let queue=Promise.resolve();
  async function read(){
    try{
      if((await fs.stat(file)).size>20*1024*1024)throw Error();
      const rows=JSON.parse(await open(await fs.readFile(file,'utf8')));
      if(!Array.isArray(rows))throw Error();
      return rows;
    }catch(err){
      if(err.code==='ENOENT')return [];
      throw Error('无法解密本机收藏，原文件未改动。请检查 Windows 用户和安全存储。');
    }
  }
  function run(kind,action,name,value){
    const work=queue.then(async()=>{
      if(!['persona','model','chat'].includes(kind))throw Error('无效分类。');
      const rows=await read();
      const group=rows.filter(r=>r.kind===kind);
      if(action==='list')return group.map(r=>({id:r.id,name:r.name}));
      const item=group.find(r=>r.id===name);
      if(action==='get'&&item)return item.value;
      if(action==='delete'&&item)rows.splice(rows.indexOf(item),1);
      else if(action==='add'){
        if(typeof name!=='string'||!name.trim()||name.length>36||/[\x00-\x1f]/.test(name))throw Error('请输入 1 至 36 字的名称。');
        if(group.some(r=>r.name===name.trim()))throw Error('同名项目已存在，请换一个名称。');
        if(group.length>=12)throw Error('每类最多 12 项，请先删除不需要的项目。');
        rows.push({kind,name:name.trim(),id:randomUUID(),value});
      }else throw Error('项目不存在，请重新选择。');
      const data=await seal(JSON.stringify(rows));
      if(data.length>20*1024*1024)throw Error('本机收藏空间不足，请先删除旧存档。');
      const tmp=file+'.'+randomUUID();
      try{
        await fs.mkdir(dir,{recursive:true});
        await fs.writeFile(tmp,data,{flag:'wx',mode:0o600});
        await fs.rename(tmp,file);
      }catch{throw Error('本机收藏写入失败。');}
      finally{await fs.rm(tmp,{force:true}).catch(()=>{});}
      return true;
    });
    queue=work.catch(()=>{});
    return work;
  }
  return run;
}
function target(settings){return JSON.stringify([binding(settings),settings.model]);}
function archive(settings,ids,pairs){
  if(!Array.isArray(ids)||!ids.length||ids.length>30||new Set(ids).size!==ids.length||ids.some(id=>!pairs.has(id)))
    throw Error('请先完成一轮普通文字聊天。');
  return {target:target(settings),pairs:ids.slice(-8).map(id=>pairs.get(id))};
}
function modelSnapshot(settings,key){
  const {baseUrl,protocol,model}=settings;
  if(protocol==='demo')throw Error('请先保存有效的模型连接。');
  return {baseUrl,protocol,model,key};
}
function personaSnapshot(text){return checkedPersona(text,{file:true});}
module.exports={collection,target,archive,modelSnapshot,personaSnapshot};
