'use strict';
const {contextBridge,ipcRenderer}=require('electron');
// Only trusted composer paste/drop events can supply image bytes.
let listening=false;
function onImagePaste(begin,current,accept,report,finish){
  if(listening)return;
  const input=document.getElementById('message');
  listening=true;
  let reading=false;
  input.addEventListener('paste',async event=>{
    if(!event.isTrusted || event.target!==input || document.activeElement!==input)return;
    const data=event.clipboardData;
    if(!data)return;
    const items=Array.from(data.items);
    if(items.some(item=>item.kind==='string' && item.type.startsWith('text/')))return;
    event.preventDefault();
    return readImage(items);
  });
  // Block browser navigation and text insertion even for rejected drops.
  document.addEventListener?.('dragover',event=>{
    event.preventDefault();
    if(event.dataTransfer)event.dataTransfer.dropEffect=event.target===input?'copy':'none';
  },true);
  document.addEventListener?.('drop',event=>{
    event.preventDefault();
    if(!event.isTrusted||event.target!==input)return;
    const data=event.dataTransfer;
    const items=Array.from(data?.items??[]);
    if(items.length!==1||items[0].kind!=='file'||data.files.length!==1||
       !items[0].webkitGetAsEntry?.()?.isFile){
      report('请只拖入一张本机图片，不支持目录、链接或多个文件。');return;
    }
    return readImage(items);
  },true);
  async function readImage(items){
    if(reading){report('请等待当前图片读取完成。');return;}
    const file=items.length===1 && items[0].kind==='file' && items[0].getAsFile();
    if(!file || file.type!==items[0].type || !['image/png','image/jpeg','image/webp'].includes(file.type)){
      report('请只添加一张 PNG、JPEG 或 WebP 图片。');return;
    }
    if(!file.size || file.size>4*1024*1024){report('图片不能为空或超过 4 MiB。');return;}
    const version=begin();
    if(!version)return;
    reading=true;
    let bitmap;
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(!current(version))return;
      const target=await ipcRenderer.invoke('luce:check-paste',file.type,bytes);
      if(!current(version))return;
      bitmap=await createImageBitmap(new Blob([bytes],{type:file.type}));
      if(!current(version))return;
      if(!bitmap.width || !bitmap.height || bitmap.width*bitmap.height>4000000)throw Error('图片最多 400 万像素。');
      const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
      canvas.getContext('2d').drawImage(bitmap,0,0);
      const png=await canvas.convertToBlob({type:'image/png'});
      if(!png.size || png.size>4*1024*1024)throw Error('转换后的图片超过 4 MiB 或为空。');
      const pixels=new Uint8Array(await png.arrayBuffer());
      if(!current(version))return;
      const next=await ipcRenderer.invoke('luce:stage-paste',pixels,target);
      if(current(version))accept(next);
      else await ipcRenderer.invoke('luce:discard-paste',next.id);
    }catch(err){
      if(current(version))report(String(err?.message??err));
    }finally{bitmap?.close();reading=false;finish(version);}
  }
}
contextBridge.exposeInMainWorld('luce',Object.freeze({
  onImagePaste,
  buddy:(action,arg)=>ipcRenderer.invoke('luce:buddy',action,arg),
  archive:(action,id,ids)=>ipcRenderer.invoke('luce:archive',action,id,ids),
  onNotice:fn=>ipcRenderer.on('luce:notice',(_,text)=>fn(text)),
  config:()=>ipcRenderer.invoke('luce:get'),
  openSettings:()=>ipcRenderer.invoke('luce:open-settings'),
  skin:()=>ipcRenderer.invoke('luce:skin-get'),
  onSkin:fn=>ipcRenderer.on('luce:skin-changed',(_,value)=>fn(value)),
  onConfig:fn=>ipcRenderer.on('luce:config-changed',(_,config)=>fn(config)),
  chat:(text,id,options)=>ipcRenderer.invoke('luce:chat',text,id,options),
  stop:()=>ipcRenderer.invoke('luce:stop'),
  capture:()=>ipcRenderer.invoke('luce:capture'),
  memories:()=>ipcRenderer.invoke('luce:memories'),
  changeMemory:(action,value)=>ipcRenderer.invoke('luce:memory-change',action,value),
  onDelta:fn=>ipcRenderer.on('luce:delta',(_,delta)=>fn(delta)),
  pickPdf:()=>ipcRenderer.invoke('luce:pdf-pick'),
  extractPdf:(id,first,last)=>ipcRenderer.invoke('luce:pdf-extract',id,first,last),
  cancelPdf:()=>ipcRenderer.invoke('luce:pdf-cancel'),
  pickAttachments:()=>ipcRenderer.invoke('luce:pick-attachments'),
  clearAttachments:id=>ipcRenderer.invoke('luce:clear-attachments',id),
  exportChat:ids=>ipcRenderer.invoke('luce:export-chat',ids),
  reset:hasVisibleTurns=>ipcRenderer.invoke('luce:reset',hasVisibleTurns===true),
  layout:open=>ipcRenderer.invoke('luce:layout',open),
  minimize:()=>ipcRenderer.invoke('luce:minimize'),
  quit:()=>ipcRenderer.invoke('luce:quit'),
  onShowChat:fn=>ipcRenderer.on('luce:show-chat',()=>fn()),
  onState:fn=>ipcRenderer.on('luce:state',(_,s)=>fn(s)),
  onGaze:fn=>ipcRenderer.on('luce:gaze',(_,d)=>fn(d))
}));
