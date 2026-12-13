'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {watchPetDisplays}=require('../src/core/display-recovery.cjs');

const area=(x,y,width,height)=>({workArea:{x,y,width,height}});
const primary=area(0,40,1600,860), left=area(-1280,-200,1280,960);
function desktop(x,y,width=236,height=276){
  const moves=[],hooks=new Map(),timers=new Set();
  const clock={
    setTimeout(fn){timers.add(fn);return fn;},
    clearTimeout(fn){timers.delete(fn);}
  };
  const screen=Object.assign(new EventEmitter(),{
    displays:[primary,left],getAllDisplays(){return this.displays;}
  });
  const win=Object.assign(new EventEmitter(),{
    bounds:{x,y,width,height},getBounds(){return this.bounds;},
    isDestroyed:()=>false,isMinimized(){return this.minimized;},
    setPosition(x,y,animate){
      assert.equal(animate,false);
      moves.push([x,y]);Object.assign(this.bounds,{x,y});
    },
    hookWindowMessage(id,fn){hooks.set(id,fn);},
    focus(){assert.fail('focus stolen');},show(){assert.fail('window shown');}
  });
  watchPetDisplays(win,screen,{clock,platform:'win32'});
  return {win,screen,moves,timers,begin:hooks.get(0x231),end:hooks.get(0x232),
    settle(){for(const fn of [...timers]){timers.delete(fn);fn();}}};
}

test('reachable draggable bar stays put on negative, primary and partially visible work areas',()=>{
  for(const [x,y] of [[-1260,-180],[500,500],[1500,60],[-100,30]]){
    const d=desktop(x,y);
    d.screen.emit('display-added');
    d.screen.emit('display-metrics-changed');
    assert.equal(d.timers.size,1);
    d.settle();
    assert.deepEqual(d.moves,[]);
  }
});

test('unplugging a display rescues the pet even when only the chat panel remains visible',()=>{
  const d=desktop(-400,0,680,590);
  d.screen.displays=[primary];
  d.screen.emit('display-removed');
  d.settle();
  assert.deepEqual(d.moves,[[0,40]]);
  assert.deepEqual(d.win.bounds,{x:0,y:40,width:680,height:590});
  d.screen.emit('display-metrics-changed');d.settle();
  assert.equal(d.moves.length,1);
});

test('resolution changes use final work areas and clamp to the nearest remaining display',()=>{
  const d=desktop(1400,780);
  d.screen.emit('display-metrics-changed');
  d.screen.displays=[area(0,0,1024,728),left];
  d.settle();
  assert.deepEqual(d.moves,[[788,452]]);
  d.screen.displays=[area(-1920,-1080,1920,1040)];
  d.screen.emit('display-metrics-changed');d.settle();
  assert.deepEqual(d.moves[1],[-236,-316]);
});

test('native move loop defers recovery and honors the final drag position',()=>{
  const d=desktop(-900,60);
  d.screen.displays=[primary];
  d.screen.emit('display-removed');
  d.begin();d.settle();
  d.screen.emit('display-metrics-changed');d.settle();
  assert.deepEqual(d.moves,[]);
  d.win.bounds.x=350;d.end();d.settle();
  assert.deepEqual(d.moves,[]);
  d.begin();d.win.bounds.x=-900;
  d.screen.emit('display-removed');d.settle();
  assert.deepEqual(d.moves,[]);
  d.end();d.settle();
  assert.deepEqual(d.moves,[[0,60]]);
});

test('minimized pet waits for restore and closing removes listeners and queued checks',()=>{
  const d=desktop(-970,80);
  d.win.minimized=true;
  d.screen.displays=[primary];
  d.screen.emit('display-removed');d.settle();
  assert.deepEqual(d.moves,[]);
  d.win.minimized=false;
  d.win.emit('restore');d.settle();
  assert.deepEqual(d.moves,[[0,80]]);
  d.screen.emit('display-added');d.win.emit('closed');
  assert.equal(d.timers.size,0);
  assert.deepEqual(d.screen.eventNames(),[]);
});
