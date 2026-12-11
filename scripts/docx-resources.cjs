'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const lock=require('../experiments/docx-node/package-lock.json');
const buildLock=require('../package-lock.json');
function inventory(){
  const files=new Map();
  function collect(dir,relative){
    for(const item of fs.readdirSync(dir,{withFileTypes:true})){
      if(item.name==='node_modules'||item.name==='.bin')continue;
      const source=path.join(dir,item.name),name=relative+'/'+item.name;
      if(item.isDirectory())collect(source,name);
      else if(item.isFile())files.set(name,source);
      else throw Error('Unexpected DOCX dependency entry');
    }
  }
  for(const name of ['index.cjs','worker.cjs','package.json'])
    files.set('docx/'+name,path.join(root,'experiments/docx-node',name));
  for(const [dir,pkg] of Object.entries(lock.packages)){
    if(!dir)continue;
    const source=path.join(root,dir);
    if(buildLock.packages[dir]?.integrity!==pkg.integrity ||
       JSON.parse(fs.readFileSync(path.join(source,'package.json'))).version!==pkg.version)
      throw Error('DOCX dependency mismatch: '+dir);
    collect(source,'docx/'+dir);
  }
  return files;
}
module.exports=async function afterPack(context){
  for(const [name,source] of inventory()){
    const dest=path.join(context.appOutDir,'resources',name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.copyFileSync(source,dest);
  }
};
module.exports.inventory=inventory;
