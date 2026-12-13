'use strict';
const {fileURLToPath,URL}=require('node:url');
// Compare only decoded local paths. No filesystem lookup, no aliases for
// another directory or document. Keep frame and webContents identity checks.
function localPage(actual,expected,windows=process.platform==='win32'){
  if(typeof actual!=='string'||!actual.startsWith('file:///')||/[?#\\]/.test(actual))return false;
  if(actual===expected)return true;
  try{
    const decode=s=>{
      if(/%(?:2f|5c|00)/i.test(s)||/(?:^|\/)\.{1,2}(?:\/|$)/.test(decodeURIComponent(s)))throw Error();
      const u=new URL(s);
      if(u.host||u.protocol!=='file:'||u.pathname.startsWith('//'))throw Error();
      const file=fileURLToPath(u,{windows});
      return windows?file.replace(/^[a-z]:/,v=>v.toUpperCase()):file;
    };
    return decode(actual)===decode(expected);
  }catch{return false;}
}
function authorized(event,target,expected){
  if(!target||target.isDestroyed()||event.sender!==target.webContents)return false;
  const frame=event.senderFrame;
  return !!frame&&frame===target.webContents.mainFrame&&localPage(frame.url,expected);
}
function fit(bounds,area,size){
  const width=Math.min(area.width,size.width),height=Math.min(area.height,size.height);
  return {x:Math.max(area.x,Math.min(bounds.x,area.x+area.width-width)),
    y:Math.max(area.y,Math.min(bounds.y,area.y+area.height-height)),width,height};
}
module.exports={localPage,authorized,fit};
