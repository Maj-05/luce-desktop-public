'use strict';
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const fs=require('node:fs/promises');
const {tmpdir}=require('node:os');
const run=promisify(execFile);
const path=require('node:path');
function decodeRegion(data){
  if(!data)return null;
  const bytes=Buffer.from(data,'base64');
  if(bytes.length<24||bytes.length>4194304||!bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))throw Error('截图格式无效或过大。');
  const w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20);
  if(!w||!h||w*h>4000000)throw Error('请选择更小的区域。');
  return {name:'选区截图.png',kind:'image',mediaType:'image/png',size:bytes.length,data};
}
async function captureRegion(signal,selfTest=false){
  if(process.platform!=='win32')throw Error('圈图功能需要 Windows 10 或更新版本。');
  const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  const source=path.resolve(__dirname,'../native/LuceRegion.cs').replace(/app\.asar([\\/])/,'app.asar.unpacked$1');
  const folder=await fs.mkdtemp(path.join(tmpdir(),'luce-region-'));
  try{
    const exe=path.join(folder,'LuceRegion.exe');
    await run(compiler,['/nologo','/target:exe','/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll','/out:'+exe,source],
      {windowsHide:true,timeout:30000,signal});
    const {stdout}=await run(exe,selfTest?['--self-test']:[],{windowsHide:true,timeout:90000,maxBuffer:6*1024*1024,signal});
    return decodeRegion(stdout.trim());
  }catch(err){throw Error(err.code===3?'选区过大。':'无法圈图，请检查桌面权限和 Windows .NET Framework。');}
  finally{await fs.rm(folder,{recursive:true,force:true});}
}
module.exports={captureRegion,decodeRegion};
