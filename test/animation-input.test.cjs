'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function petWindow() {
  const elements = new Map();
  const media = {matches: false};
  const listeners = {};
  let now = 0, nextPaint, frame;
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
    if (!elements.has(id)) elements.set(id, {append() {}});
    return elements.get(id);
  }
  get('avatar').getContext = () => ({
    clearRect() {},
    drawImage(_image, x, y) { frame = [y / 208, x / 192]; }
  });
  const window = {luce: bridge};
  const context = vm.createContext({
    window, document: {getElementById: get, createElement: () => ({})},
    Image: class {complete = true; naturalWidth = 192;set src(_){this.onload?.();}},
    matchMedia: () => media, performance: {now: () => now},
    requestAnimationFrame: callback => { nextPaint = callback; }
  });
  const ui = path.join(__dirname, '../src/ui');
  const html = readFileSync(path.join(ui, 'index.html'), 'utf8');
  for (const [, script] of html.matchAll(/<script src="([^"]+)"/g)) {
    vm.runInContext(readFileSync(path.join(ui, script), 'utf8'), context, {filename: script});
  }
  const sprite = get('sprite');
  return {
    window, sprite, media, skin:listeners.skin,
    paint(t) { now = t; nextPaint(t); return frame; },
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
