'use strict';
// Parent waits for each Electron process to exit before starting the replacement.
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const [oldResources,newResources]=process.argv.slice(2);
const sha=buffer=>createHash('sha256').update(buffer).digest('hex');

function launch(mode,resources,profile,baseUrl){
  return new Promise((resolve,reject)=>{
    const child=spawn(require('electron'),[path.join(__dirname,'check-packaged-upgrade.cjs'),mode,resources,profile,baseUrl],{stdio:'inherit',windowsHide:true});
    const timer=setTimeout(()=>{child.kill();reject(Error(mode+' timed out'));},60000);
    child.once('error',err=>{clearTimeout(timer);reject(err);});
    child.once('close',code=>{clearTimeout(timer);code===0?resolve():reject(Error(mode+' process failed: '+code));});
  });
}
async function main(){
  assert.equal(process.platform,'win32','Windows secure storage is required');
  // Preserve the package name (Electron's default userData folder), the
  // Windows product name and application ID across portable releases.
  assert.equal(require('../package.json').name,'luce-desktop');
  assert.equal(require('../package.json').build.productName,'Luce');
  assert.equal(require('../package.json').build.appId,'app.luce.desktop');
  const asar=await import('@electron/asar');
  for(const resources of [oldResources,newResources]){
    const metadata=JSON.parse(asar.extractFile(path.join(resources,'app.asar'),'package.json'));
    assert.equal(metadata.name,'luce-desktop');
  }
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'luce-upgrade-'));
  const requests=[];
  const server=http.createServer(async(req,res)=>{
    try{
      const chunks=[];
      for await(const chunk of req)chunks.push(chunk);
      requests.push({url:req.url,authorization:req.headers.authorization,body:JSON.parse(Buffer.concat(chunks))});
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({choices:[{message:{content:'upgrade fixture reply'}}]}));
    }catch{res.writeHead(400);res.end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  try{
    const baseUrl='http://127.0.0.1:'+server.address().port+'/v1';
    await launch('seed',oldResources,profile,baseUrl);
    assert.equal(requests.length,0,'Old launch must not send anything');
    const stateFiles=['settings.json','custom-pet.png'];
    const before=await Promise.all(stateFiles.map(async n=>sha(await fs.readFile(path.join(profile,n)))));
    await launch('verify',newResources,profile,baseUrl);
    assert.equal(requests.length,1);
    const request=requests[0];
    assert.ok(request.url==='/v1/chat/completions'&&request.authorization==='Bearer synthetic-upgrade-key','Restored endpoint or credential was not used');
    assert.equal(request.body.model,'upgrade-fixture-model');
    assert.deepEqual(request.body.messages,[{role:'system',content:'Synthetic upgrade persona'},{role:'user',content:'upgrade check'}]);
    assert.deepEqual(await Promise.all(stateFiles.map(async n=>sha(await fs.readFile(path.join(profile,n))))),before,'Loading the profile changed its saved files');
    console.log('Portable upgrade: old process exited; replacement used identical saved settings and pet with no profile rewrite.');
  }finally{
    await new Promise(resolve=>server.close(resolve));
    await fs.rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:300});
  }
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
