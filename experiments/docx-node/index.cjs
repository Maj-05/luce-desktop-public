'use strict';
const {Worker} = require('node:worker_threads');
async function previewDetails(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 2*1024*1024) throw Error('DOCX 文件过大或格式不支持。');
  const worker = new Worker(require.resolve('./worker.cjs'), {
    workerData:Uint8Array.from(bytes), resourceLimits:{maxOldGenerationSizeMb:32,maxYoungGenerationSizeMb:8,stackSizeMb:2}
  });
  let timer;
  try {
    return await new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('DOCX 无法读取，或超出大小限制。'));
      timer=setTimeout(fail,5000);
      worker.once('error',fail);
      worker.once('exit',fail);
      worker.once('message',msg=>{
        if(msg.error==='table-without-paragraphs'){
          reject(Error('文档含有表格，表格外没有可预览的普通段落。可将需要的单元格文字复制到聊天输入框。'));
        }else if(typeof msg.text==='string' && typeof msg.hasTable==='boolean'){
          resolve(msg);
        }else fail();
      });
    });
  } finally {clearTimeout(timer);await worker.terminate();}
}
async function preview(bytes){return (await previewDetails(bytes)).text;}
module.exports={preview,previewDetails};
