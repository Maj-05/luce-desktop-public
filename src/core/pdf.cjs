'use strict';
const path=require('node:path');
const {Worker}=require('node:worker_threads');
const {readBoundedFile}=require('./attachments.cjs');
const {readFile}=require('node:fs/promises');
let modulePromise;
const MAX_BYTES=4*1024*1024;
function validateRange(first,last) {
  if (![first,last].every(Number.isInteger) || first<1 || last<first || last>200 || last-first>=8) {
    throw Error('请输入有效的连续页码，每次最多 8 页。');
  }
  return [first,last];
}
function validateBytes(bytes) {
  if (!bytes.length || bytes.length>MAX_BYTES || !/^%PDF-[12]\.\d/.test(bytes.subarray(0,8).toString('ascii'))) {
    throw Error('请选择 4 MiB 以内的普通 PDF 文件。');
  }
  if (!/%%EOF\s*$/.test(bytes.subarray(-1024).toString('latin1'))) throw Error('PDF 文件不完整或已损坏。');
}
async function readPdf(filePath) {
  const name=path.basename(filePath).replace(/[\p{Cc}\p{Cf}]/gu,'�');
  if (path.extname(name).toLowerCase()!=='.pdf') throw Error('请选择 PDF 文件。');
  const bytes=await readBoundedFile(filePath,name,MAX_BYTES);
  validateBytes(bytes);
  return {name,bytes};
}
async function inspectPdf(bytes,range,signal,{timeout=5000}={}) {
  validateBytes(bytes);
  if (range) validateRange(...range);
  signal?.throwIfAborted();
  const appRoot=path.resolve(__dirname,'../..');
  const packed=path.basename(appRoot)==='app.asar';
  const workerFile=path.join(packed?path.dirname(appRoot):appRoot,packed?'pdf':'src/pdf','worker.cjs');
  const wasmPath=packed?path.join(path.dirname(workerFile),'pdfium.wasm'):require.resolve('@embedpdf/pdfium/pdfium.wasm');
  modulePromise??=readFile(wasmPath).then(bytes=>WebAssembly.compile(bytes)).catch(()=>{
    modulePromise=null;
    throw Error('PDF 解析组件不可用。');
  });
  const module=await modulePromise;
  signal?.throwIfAborted();
  const worker=new Worker(workerFile,{workerData:{bytes:new Uint8Array(bytes),range,module},
    resourceLimits:{maxOldGenerationSizeMb:32,maxYoungGenerationSizeMb:8,stackSizeMb:2}});
  let timer,abort;
  try {
    return await new Promise((resolve,reject)=>{
      abort=()=>reject(Error('已取消读取 PDF。'));
      signal?.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>reject(Error('PDF 解析超时，请缩小文件或页码范围。')),timeout);
      worker.once('message',msg=>msg.error?reject(Error(msg.error)):resolve(msg.result));
      worker.once('error',()=>reject(Error('PDF 解析失败或资源超限。')));
      worker.once('exit',()=>reject(Error('PDF 解析进程已结束。')));
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',abort);
    await worker.terminate();
  }
}
module.exports={readPdf,inspectPdf,validateRange};
