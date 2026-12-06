'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
function memoryStore(directory){
  const file=path.join(directory,'memory.json');
  let tail=Promise.resolve();
  async function load(){
    try{
      const data=JSON.parse(await fs.readFile(file,'utf8'));
      if(typeof data.enabled!=='boolean'||!Array.isArray(data.items)||data.items.length>50||
        !data.items.every(i=>typeof i.id==='string'&&typeof i.text==='string'&&i.text.length<=500))throw Error();
      return data;
    }catch(e){if(e.code==='ENOENT')return {enabled:true,items:[]};throw new Error('本地记忆文件无法读取。');}
  }
  function change(action){
    const result=tail.then(async()=>{
      const data=await load();action(data);
      await fs.mkdir(directory,{recursive:true});
      await fs.writeFile(file+'.next',JSON.stringify(data),{mode:0o600});
      await fs.rename(file+'.next',file);return data;
    });
    tail=result.catch(()=>{});return result;
  }
  return {
    read:()=>tail.then(load),
    enable:enabled=>change(d=>{if(typeof enabled!=='boolean')throw Error('无效的开关。');d.enabled=enabled;}),
    forget:id=>change(d=>{d.items=d.items.filter(i=>i.id!==id);}),
    remember:(text,key)=>change(d=>{
      if(!d.enabled||typeof text!=='string'||!text.trim()||text.length>500||d.items.length>=50)throw Error('请开启记忆并输入 1 至 500 字，最多保存 50 条。');
      if((key&&text.includes(key))||/sk-[\w-]{8,}|gh[pousr]_|bearer\s+\S+|-----BEGIN .*PRIVATE KEY|(?:password|api[_ -]?key|token|密码|密钥)\s*[:=：]/i.test(text))throw Error('请移除密钥或凭据。');
      d.items.push({id:randomUUID(),text:text.trim()});
    })
  };
}
module.exports={memoryStore};
