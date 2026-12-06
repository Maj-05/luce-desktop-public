'use strict';
const {crc32, inflateSync, deflateSync} = require('node:zlib');
const {isMainThread, parentPort, workerData} = require('node:worker_threads');
const WIDTH = 1536, HEIGHT = 2288, STRIDE = WIDTH*4, LIMIT = 8*1024*1024;
const counts = [6,8,8,4,5,8,6,6,6,8,8];
const signature = Buffer.from('89504e470d0a1a0a','hex');
function chunk(name,data) {
  const out = Buffer.alloc(data.length+12);
  out.writeUInt32BE(data.length); out.write(name,4); data.copy(out,8);
  out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4);
  return out;
}
function encode(scanlines) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH); header.writeUInt32BE(HEIGHT,4);
  header[8]=8; header[9]=6;
  return Buffer.concat([signature,chunk('IHDR',header),chunk('IDAT',deflateSync(scanlines)),chunk('IEND',Buffer.alloc(0))]);
}
function paeth(a,b,c) {
  const p=a+b-c, x=Math.abs(p-a), y=Math.abs(p-b), z=Math.abs(p-c);
  return x<=y && x<=z ? a : y<=z ? b : c;
}
function decode(input) {
  const invalid = () => new Error('PNG 不完整或格式不支持。请导出静态、非交错的 8 位 RGBA 透明 PNG。');
  if(input.length>LIMIT || !input.subarray(0,8).equals(signature))throw invalid();
  const parts=[];let end=false, entries=0;
  for(let pos=8; pos<input.length;) {
    if(++entries>2048 || pos+12>input.length)throw invalid();
    const n=input.readUInt32BE(pos), next=pos+n+12;
    if(next>input.length)throw invalid();
    const name=input.toString('latin1',pos+4,pos+8), data=input.subarray(pos+8,next-4);
    if(crc32(input.subarray(pos+4,next-4))!==input.readUInt32BE(next-4))throw invalid();
    if(entries===1 && name!=='IHDR')throw invalid();
    if(name==='IHDR'){
      if(entries!==1 || n!==13)throw invalid();
      if(data.readUInt32BE()!==WIDTH||data.readUInt32BE(4)!==HEIGHT)throw Error('画布必须是 1536 × 2288 像素，完整保留 8 列 × 11 行。');
      if(!data.subarray(8).equals(Buffer.from([8,6,0,0,0])))throw invalid();
    }else if(name==='IDAT')parts.push(data);
    else if(name==='IEND'){
      if(n || next!==input.length)throw invalid();
      end=true;
    }else if(['acTL','fcTL','fdAT'].includes(name)||(!/^[a-z][A-Za-z]{3}$/.test(name)&&name!=='PLTE'))throw invalid();
    pos=next;
  }
  if(!end || !parts.length)throw invalid();
  const size=(STRIDE+1)*HEIGHT, compressed=Buffer.concat(parts);
  let rows;
  try{
    const decoded=inflateSync(compressed,{maxOutputLength:size,info:true});
    if(decoded.engine.bytesWritten!==compressed.length)throw invalid();
    rows=decoded.buffer;
  }catch{throw invalid();}
  if(rows.length!==size)throw invalid();
  const occupied=counts.map(()=>new Set());
  let transparent=false;
  for(let y=0;y<HEIGHT;y++){
    const row=y*(STRIDE+1), filter=rows[row];
    if(filter>4)throw invalid();
    rows[row]=0;
    for(let i=0;i<STRIDE;i++){
      const k=row+1+i;
      if(filter){
        const a=i>=4?rows[k-4]:0, b=y?rows[k-STRIDE-1]:0, c=i>=4&&y?rows[k-STRIDE-5]:0;
        rows[k]+=filter===1?a:filter===2?b:filter===3?((a+b)>>1):paeth(a,b,c);
      }
      if((i&3)===3){
        if(rows[k]===0)transparent=true;
        else occupied[Math.floor(y/208)].add(Math.floor((i>>2)/192));
      }
    }
  }
  if(!transparent)throw Error('请导出透明背景，不要把棋盘格或说明线画进图片。');
  const cells=occupied.map((set,r)=>Array.from(set).filter(c=>c<counts[r]).sort((a,b)=>a-b));
  if(!cells[0].length)throw Error('待机行前 6 格中至少要画一格。');
  const bytes=encode(rows);
  if(bytes.length>LIMIT)throw Error('转换后的桌宠超过 8 MiB，请简化画面。');
  return {bytes,cells};
}
if(!isMainThread && workerData?.petPng){
  try{const {bytes,cells}=decode(Buffer.from(workerData.petPng));parentPort.postMessage({bytes,cells});}
  catch(e){parentPort.postMessage({error:e.message});}
}
module.exports={decode,encode,WIDTH,HEIGHT,LIMIT};
