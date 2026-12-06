'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const defs=[
  {name:'local_time',description:'读取本机时间与时区。',properties:{}},
  {name:'list_notes',description:'查看 Luce 私有笔记；只读取 Luce 自己的数据目录，不读取其他文件。',properties:{}},
  {name:'add_note',description:'在 Luce 私有数据中记一条短笔记。',properties:{text:{type:'string',description:'要原样保存的一条笔记，不超过 500 字。'}}}
];
function valid(def,raw) {
  if(typeof raw!=='string'||raw.length>8192) return null;
  let v;try{v=JSON.parse(raw);}catch{return null;}
  if (!v || typeof v!=='object'||Array.isArray(v)) return null;
  if (def.name!=='add_note') return Object.keys(v).length===0?{}:null;
  if(Object.keys(v).length!==1||typeof v.text!=='string'||!v.text.trim()||v.text.length>500) return null;
  return {text:v.text.trim()};
}
async function noteList(dir) {
  try {
    const data=await fs.readFile(path.join(dir,'notes.json'),'utf8');
    if (data.length>160000) throw new Error('too many notes');
    const v=JSON.parse(data);
    if (!Array.isArray(v)) throw new Error('invalid storage');
    return v;
  } catch(e){if(e.code==='ENOENT') return []; throw e;}
}
function makeRunner({dir,approve}) {
  return async call=>{
    const d=defs.find(t=>t.name===call.name);
    if (!d) return {status:'unsupported'};
    const args=valid(d,call.args);
    if (!args) return {status:'invalid_arguments'};
    if (!await approve(d,args)) return {status:'denied'};
    try {
      if(d.name==='local_time') return {status:'ok',value:new Date().toLocaleString('zh-CN',{timeZoneName:'short'})};
      const notes=await noteList(dir);
      if(d.name==='list_notes') return {status:'ok',notes:notes.slice(-12)};
      await fs.mkdir(dir,{recursive:true});
      const file=path.join(dir,'notes.json');
      await fs.writeFile(file+'.next',JSON.stringify([...notes.slice(-99),{text:args.text,at:new Date().toISOString()}]),{mode:0o600});
      await fs.rename(file+'.next',file);
      return {status:'ok',saved:true};
    }catch{return {status:'local_storage_error'};}
  };
}
module.exports={defs,makeRunner};
