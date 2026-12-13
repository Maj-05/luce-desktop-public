'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function petWindow(deferredImages) {
  const elements = new Map();
  const media = {matches: false,addEventListener(_,fn){this.change=fn;}};
  const listeners = {};
  let now = 0, nextPaint, frame, callbacks=0;
  const calls={clear:0,draw:0};
  const settings = followCursor => ({settings: {followCursor, protocol: 'demo'}});
  const bridge = {
    config: async () => settings(true),
    skin:async()=>null,onSkin:fn=>{listeners.skin=fn;},
    onConfig: fn => { listeners.config = fn; },
    onGaze: fn => { listeners.gaze = fn; },
    onState: fn => { listeners.state = fn; },
    onImagePaste() {}, onShowChat() {}, onDelta() {}
  };
  function get(id) {
    if (!elements.has(id)) elements.set(id, {append() {},addEventListener(){}});
    return elements.get(id);
  }
  get('workspace').dataset = {};
  get('avatar').getContext = () => ({
    clearRect() { calls.clear++; },
    drawImage(_image, x, y) { calls.draw++; frame = [y / 208, x / 192]; }
  });
  const window = {luce: bridge};
  const context = vm.createContext({
    window, document: {getElementById: get, createElement: () => ({})},
    Image: class {
      complete=false;
      naturalWidth=192;
      set src(_){
        if(deferredImages)deferredImages.push(this);
        else this.finish();
      }
      finish(){this.complete=true;this.onload?.();}
    },
    matchMedia: () => media, performance: {now: () => now},
    requestAnimationFrame: callback => {
      assert.ok(!nextPaint,'only one pet frame may be pending');
      nextPaint=callback;
    }
  });
  const ui = path.join(__dirname, '../src/ui');
  const html = readFileSync(path.join(ui, 'index.html'), 'utf8');
  for (const [, script] of html.matchAll(/<script src="([^"]+)"/g)) {
    vm.runInContext(readFileSync(path.join(ui, script), 'utf8'), context, {filename: script});
  }
  const sprite = get('sprite');
  return {
    window, sprite, media, calls, canvas:get('avatar'), skin:listeners.skin, state:listeners.state,
    reduce:enabled=>listeners.config({settings:{...settings(true).settings,reduceMotion:enabled}}),
    get callbacks(){return callbacks;},
    get queued(){return Boolean(nextPaint);},
    paint(t) {
      now=t;
      const run=nextPaint;
      nextPaint=null;
      if(run){callbacks++;run(t);}
      return frame;
    },
    down(key, repeat = false) { sprite.onkeydown({key, repeat, preventDefault() {}}); },
    up(key) { sprite.onkeyup({key}); },
    gaze: listeners.gaze, follow: enabled => listeners.config(settings(enabled))
  };
}

test('held arrows advance through the original eight frames and switches ignore stale repeats and keyups', () => {
  const pet = petWindow();
  pet.down('ArrowRight');
  for (let t = 0; t < 2400; t += 40) {
    pet.paint(t);
    pet.down('ArrowRight', true);
    assert.deepEqual(pet.paint(t), [1, Math.min(7, Math.floor((t % 1060) / 120))]);
  }
  pet.down('ArrowLeft');
  pet.down('ArrowRight', true);
  pet.up('ArrowRight');
  assert.deepEqual(pet.paint(2480), [2, 1]);
  pet.up('ArrowLeft');
  assert.deepEqual(pet.paint(3419), [2, 7]);
  assert.equal(pet.paint(3420)[0], 0);
});

test('arrow taps, lost focus and one-shot actions return to idle', () => {
  const pet = petWindow();
  pet.down('ArrowLeft');
  pet.up('ArrowLeft');
  assert.deepEqual(pet.paint(840), [2, 7]);
  assert.equal(pet.paint(1060)[0], 0);
  pet.down('ArrowRight');
  pet.paint(2360);
  pet.sprite.onblur();
  assert.equal(pet.paint(3180)[0], 0);
  pet.down('ArrowRight');
  pet.window.onblur();
  assert.equal(pet.paint(4240)[0], 0);
  pet.down('ArrowUp');
  pet.paint(4500);
  pet.down('ArrowUp', true);
  assert.equal(pet.paint(5080)[0], 0);
});

test('stationary gaze renews on every sample, expires after silence and yields to actions or the neutral zone', () => {
  const pet = petWindow();
  for (let t = 0; t <= 3300; t += 110) {
    pet.paint(t);
    pet.gaze(13);
    assert.deepEqual(pet.paint(t), [10, 5]);
  }
  assert.deepEqual(pet.paint(4899), [10, 5]);
  assert.equal(pet.paint(4900)[0], 0);
  pet.gaze(0);
  assert.deepEqual(pet.paint(4901), [9, 0]);
  pet.sprite.onclick();
  assert.equal(pet.paint(4902)[0], 3);
  assert.deepEqual(pet.paint(5601), [9, 0]);
  pet.gaze(-1);
  assert.equal(pet.paint(5602)[0], 0);
});

test('turning off follow clears old samples and reduced motion uses the still frame', () => {
  const pet = petWindow();
  pet.gaze(7);
  pet.follow(false);
  pet.gaze(4);
  assert.equal(pet.paint(100)[0], 0);
  pet.follow(true);
  assert.equal(pet.paint(101)[0], 0);
  pet.gaze(4);
  assert.deepEqual(pet.paint(102), [9, 4]);
  pet.media.matches = true;
  pet.gaze(15);
  assert.deepEqual(pet.paint(500), [0, 0]);
});

test('custom atlas uses drawn columns, idle fallbacks and native 192 × 208 cells; restore returns refined Luce',()=>{
  const pet=petWindow();
  const cells=[[2],[],[1,7],[],[],[],[],[],[],[5],[]];
  pet.skin({src:'fixture',cells});
  assert.deepEqual(pet.paint(0),[0,2]);
  pet.down('ArrowRight');assert.deepEqual(pet.paint(240),[0,2]);
  pet.down('ArrowLeft');assert.deepEqual(pet.paint(380),[2,7]);pet.up('ArrowLeft');
  pet.paint(1200);pet.gaze(5);assert.deepEqual(pet.paint(1201),[9,5]);
  pet.gaze(9);assert.deepEqual(pet.paint(1202),[0,2]);
  pet.skin(null);pet.gaze(9);assert.deepEqual(pet.paint(1203),[10,1]);
});

test('saved reduced motion suppresses automatic poses and gaze but preserves manual feedback',()=>{
  const pet=petWindow();
  pet.gaze(13);
  assert.deepEqual(pet.paint(0),[10,5]);
  pet.down('ArrowRight');
  pet.reduce(true);
  let time=0;
  for(const name of ['waiting','running','failed','review','waving','idle']){
    pet.state(name);
    pet.gaze(5);
    assert.deepEqual(pet.paint(time+=70),[0,0]);
    assert.deepEqual(pet.paint(time+=70),[0,0]);
  }
  pet.sprite.onclick();
  assert.deepEqual(pet.paint(1180),[3,0]);
  pet.sprite.ondblclick();
  assert.deepEqual(pet.paint(1510),[4,0]);
  pet.down('ArrowLeft');
  assert.deepEqual(pet.paint(2000),[2,0]);
  pet.reduce(false);
  assert.deepEqual(pet.paint(2001),[0,0]);
  pet.gaze(6);
  assert.deepEqual(pet.paint(2010),[9,6]);
  pet.media.matches=true;pet.media.change();
  pet.reduce(false);
  pet.state('waving');
  assert.deepEqual(pet.paint(2330),[0,0]);
  pet.media.matches=false;pet.media.change();
  assert.deepEqual(pet.paint(2650),[0,1]);
});

test('reduced custom pet uses the first drawn cell and falls back for missing actions',()=>{
  const pet=petWindow();
  pet.skin({src:'fixture',cells:[[2,4],[],[1,7],[],[],[],[],[],[],[5],[]]});
  pet.reduce(true);
  pet.gaze(5);
  assert.deepEqual(pet.paint(300),[0,2]);
  pet.sprite.onclick();
  assert.deepEqual(pet.paint(440),[0,2]);
  pet.down('ArrowLeft');
  assert.deepEqual(pet.paint(700),[2,1]);
  pet.reduce(false);
  pet.down('ArrowLeft');
  assert.deepEqual(pet.paint(840),[2,7]);
});

test('unchanged pet pixels need only one draw per 600 display ticks',t=>{
  const counts={};
  for(const mode of ['reduced','single-cell','steady-gaze']){
    const pet=petWindow();
    if(mode==='reduced')pet.reduce(true);
    if(mode==='single-cell')pet.skin({src:'still',cells:[[2],[],[],[],[],[],[],[],[],[],[]]});
    for(let i=0;i<600;i++){
      if(mode==='steady-gaze'&&i%6===0)pet.gaze(6);
      const frame=pet.paint(i*1000/60);
      assert.deepEqual(frame,mode==='reduced'?[0,0]:mode==='single-cell'?[0,2]:[9,6]);
    }
    counts[mode]=pet.calls;
  }
  t.diagnostic(JSON.stringify(counts));
  for(const calls of Object.values(counts))assert.deepEqual(calls,{clear:1,draw:1});
});

test('same-cell skin swaps, restored canvas and resumed input repaint at the next callback',()=>{
  const pet=petWindow();
  const cells=[[0],[],[],[],[],[],[],[],[],[],[]];
  pet.reduce(true);
  pet.paint(0);
  for(const src of ['first','second',null]){
    const before=pet.calls.draw;
    pet.skin(src?{src,cells}:null);
    assert.deepEqual(pet.paint(10*before),[0,0]);
    assert.equal(pet.calls.draw,before+1);
  }
  pet.canvas.oncontextrestored();
  pet.paint(50);
  assert.equal(pet.calls.draw,5);
  pet.sprite.onclick();
  assert.deepEqual(pet.paint(51),[3,0]);
  assert.deepEqual(pet.paint(750),[0,0]);
  pet.reduce(false);
  pet.gaze(12);
  assert.deepEqual(pet.paint(751),[10,4]);
  pet.gaze(13);
  assert.deepEqual(pet.paint(752),[10,5]);
  pet.down('ArrowRight');
  assert.deepEqual(pet.paint(753),[1,0]);
  assert.deepEqual(pet.paint(871),[1,0]);
  assert.deepEqual(pet.paint(872),[1,1]);
  assert.deepEqual(pet.calls,{clear:11,draw:11});
});

test('reduced idle stops scheduling until the next visible change',t=>{
  const pet=petWindow();
  pet.reduce(true);
  for(let i=0;i<600;i++)pet.paint(i*1000/60);
  t.diagnostic('reduced idle callbacks over 600 display ticks: '+pet.callbacks);
  assert.equal(pet.callbacks,1);
  assert.equal(pet.queued,false);
  pet.gaze(3);
  pet.state('waving');
  assert.equal(pet.queued,false);
  pet.sprite.onclick();
  assert.deepEqual(pet.paint(10000),[3,0]);
  assert.deepEqual(pet.paint(10700),[0,0]);
  assert.equal(pet.queued,false);
  pet.down('ArrowRight');
  assert.deepEqual(pet.paint(10701),[1,0]);
  pet.up('ArrowRight');
  assert.deepEqual(pet.paint(11760),[0,0]);
  assert.equal(pet.queued,false);
  pet.reduce(false);
  const before=pet.callbacks;
  for(let i=0;i<600;i++)pet.paint(11761+i*1000/60);
  assert.equal(pet.callbacks-before,600);
  pet.media.matches=true;pet.media.change();
  assert.deepEqual(pet.paint(22000),[0,0]);
  assert.equal(pet.queued,false);
  pet.media.matches=false;pet.media.change();
  assert.deepEqual(pet.paint(22320),[0,1]);
  assert.equal(pet.queued,true);
});

test('sleeping pet wakes on late image load and fallback, ignoring superseded skins',()=>{
  const images=[],pet=petWindow(images);
  pet.reduce(true);
  assert.equal(pet.paint(0),undefined);
  assert.equal(pet.queued,false);
  images[0].finish();
  assert.deepEqual(pet.paint(20),[0,0]);
  assert.equal(pet.queued,false);
  const cells=[[3],[],[],[],[],[],[],[],[],[],[]];
  pet.skin({src:'stale',cells});
  pet.skin({src:'latest',cells});
  images[1].finish();
  assert.equal(pet.queued,false);
  images[2].finish();
  assert.deepEqual(pet.paint(40),[0,3]);
  assert.equal(pet.queued,false);
  pet.skin({src:'broken',cells});
  images[3].onerror();
  assert.deepEqual(pet.paint(60),[0,0]);
  assert.equal(pet.queued,false);
  pet.sprite.onclick();
  pet.sprite.ondblclick();
  assert.deepEqual(pet.paint(80),[4,0]);
});
