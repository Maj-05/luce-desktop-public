'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {companion}=require('../src/core/companion.cjs');
const {nativeTools}=require('../src/core/windows-companion.cjs');
const {normalize,DEFAULT}=require('../src/core/settings.cjs');
test('offline focus, delayed alarm, cancel, greeting cooldown and restart',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'luce-bond-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let time=0,tick;
  const notices=[],clock={setTimeout(fn){tick=fn;return 1;},clearTimeout(){tick=null;}};
  const make=()=>companion(dir,t=>notices.push(t),()=>time,clock);
  const pet=make();await pet.load();
  assert.equal(pet.greet().points,1);
  assert.equal(pet.greet(),false);
  assert.throws(()=>pet.start(0,'',false));
  pet.start(25,'',true);
  assert.throws(()=>pet.start(2,'other',false));
  time=1499999;tick();assert.equal(notices.length,0);
  time+=10000;tick();assert.equal(pet.status().points,6);
  pet.start(1,'喝水',false);time+=60000;tick();
  assert.match(notices[1],/喝水/);
  pet.start(5,'',false);pet.stop();assert.equal(tick,null);
  await pet.flush();const again=make();await again.load();
  assert.deepEqual(again.status(),{points:6,alarm:null});
});
function processMock(){
  const child=Object.assign(new EventEmitter(),{stdout:new EventEmitter(),commands:[]});
  child.stdin={write:s=>child.commands.push(s),end:s=>child.commands.push(s)};
  child.kill=()=>child.emit('close',null);
  return child;
}
test('game mode hides and restores only its own hidden window and respects manual reveal',()=>{
  let visible=true,min=false,restores=0,proc;
  const w={isDestroyed:()=>false,isVisible:()=>visible,isMinimized:()=>min,isEnabled:()=>true,
    hide(){visible=false;},showInactive(){restores++;visible=true;}};
  const tools=nativeTools(()=>w,()=>{},()=>proc=processMock());
  tools.quiet(false);assert.equal(proc,undefined);
  tools.quiet(true);
  const full=b=>proc.stdout.emit('data',b?'1\r\n':'0\r\n');
  full(true);assert.equal(visible,false);full(false);assert.equal(restores,1);
  min=true;full(true);full(false);assert.equal(restores,1);
  min=false;full(true);tools.reveal();visible=true;full(true);assert.ok(visible);
  full(false);full(true);tools.quiet(false);assert.equal(restores,2);
  tools.close();
});
test('speech sends only fixed scripts, cancels early release and returns recognized text',async()=>{
  let proc;
  const tools=nativeTools(()=>null,()=>{},script=>{
    assert.ok(!script.includes('用户输入'));return proc=processMock();
  });
  const early=tools.listen();
  tools.release();proc.stdout.emit('data','READY\r\n');
  assert.deepEqual(proc.commands,['STOP\n']);proc.emit('close',1);
  assert.equal(await early,'');
  const voice=tools.listen();
  proc.stdout.emit('data','READY\n');
  proc.stdout.emit('data',Buffer.from('用户输入').toString('base64')+'\n');
  tools.release();proc.emit('close',0);
  assert.equal(await voice,'用户输入');
  tools.read('用户输入');
  assert.equal(Buffer.from(proc.commands[0],'base64').toString(),'用户输入');
  tools.close();
});
test('custom timings stay bounded and game mode defaults off',()=>{
  assert.equal(normalize(DEFAULT).gameQuiet,false);
  assert.deepEqual(normalize({...DEFAULT,frameTimes:{0:-320,1:80,2:0,3:1,9:600}}).frameTimes,{0:-320,1:80});
});

test('pause preserves milliseconds, ignores stale callbacks and rewards focus once',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'luce-pause-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let time=0;
  const notices=[],jobs=[];
  const clock={setTimeout(fn){return jobs.push(fn);},clearTimeout(){}};
  const make=()=>companion(dir,msg=>notices.push(msg),()=>time,clock);
  const pet=make();
  pet.start(25,'',true);
  time=12345;
  const frozen=pet.pause();
  assert.deepEqual(frozen.alarm,{name:'专注',focus:true,remaining:1487655});
  time+=2000000;
  jobs[0]();
  assert.deepEqual(pet.pause(),frozen);
  assert.throws(()=>pet.start(2,'',false));
  assert.equal(make().status().alarm,null);
  const end=pet.resume().alarm.end;
  assert.equal(end,time+1487655);
  time=end-1;
  assert.equal(pet.resume().alarm.end,end);
  jobs[0]();
  assert.equal(jobs.length,2);
  jobs[1]();
  assert.equal(notices.length,0);
  time=end;
  jobs[2]();jobs[2]();
  assert.deepEqual(pet.status(),{points:5,alarm:null});
  assert.equal(notices.length,1);
  await pet.flush();
});

test('reminder retains label, supports paused cancel and handles deadline race',()=>{
  let time=0,tick;
  const notices=[];
  const pet=companion('',msg=>notices.push(msg),()=>time,{setTimeout(fn){tick=fn;},clearTimeout(){}});
  pet.start(1,'喝水',false);
  const stale=tick;
  pet.pause();pet.stop();
  assert.equal(pet.resume().alarm,null);
  pet.start(1,'散步',false);
  time=10000;pet.pause();time=100000;pet.resume();
  time=150000;stale();
  assert.equal(notices.length,0);
  pet.pause();tick();
  assert.deepEqual(notices,['散步，时间到！']);
  assert.equal(pet.status().points,0);
});
