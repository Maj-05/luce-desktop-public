'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {DEFAULT, normalize} = require('../src/core/settings.cjs');
const {chatShortcut, normalizeShortcut} = require('../src/core/chat-shortcut.cjs');

test('legacy profiles opt out and only deliberate modifier combinations are accepted', () => {
  const {shortcutEnabled, chatShortcut, ...legacy} = DEFAULT;
  assert.deepEqual(normalize(legacy), DEFAULT);
  assert.equal(normalizeShortcut(' alt + CTRL + l '), 'Ctrl+Alt+L');
  for (const value of ['L','Ctrl+L','Alt+Alt+L','Win+Ctrl+L','Alt+Ctrl+Delete',123]) {
    assert.throws(() => normalize({...legacy, shortcutEnabled:true, chatShortcut:value}), /组合键/);
  }
  assert.equal(normalize({...legacy, chatShortcut:'broken'}).chatShortcut, 'Ctrl+Alt+L');
});

test('reservation, conflict, disk failure, disabling and restart preserve the intended binding', async () => {
  const callbacks = new Map();
  const blocked = 'Alt+Shift+K';
  const registry = {
    isRegistered:key=>callbacks.has(key),
    register(key, fn) {
      if(key === blocked || callbacks.has(key)) return false;
      callbacks.set(key, fn); return true;
    },
    unregister(key) { callbacks.delete(key); }
  };
  let opens=0;
  const manager=chatShortcut(registry,()=>opens++);
  const first={...DEFAULT,shortcutEnabled:true};
  const second={...first,chatShortcut:'Ctrl+Shift+J'};
  await manager.apply(DEFAULT);
  assert.equal(callbacks.size,0);
  await manager.apply(first);
  const firstCallback=callbacks.get(first.chatShortcut);
  await assert.rejects(manager.apply({...first,chatShortcut:blocked},()=>assert.fail('unexpected save')),/无法注册/);
  await assert.rejects(manager.apply(second,async()=>{
    callbacks.get(second.chatShortcut)();
    assert.equal(opens,0);
    firstCallback();
    throw Error('disk full');
  }),/disk full/);
  assert.deepEqual([...callbacks.keys()],[first.chatShortcut]);
  await manager.apply(second);
  firstCallback();
  assert.equal(opens,1);
  callbacks.get(second.chatShortcut)();
  assert.equal(opens,2);
  await manager.apply({...second});
  await manager.apply(DEFAULT);
  assert.equal(callbacks.size,0);
  await manager.apply(second);
  manager.close();
  assert.equal(callbacks.size,0);
  const restarted=chatShortcut(registry,()=>opens++);
  await restarted.apply(second);
  callbacks.get(second.chatShortcut)();
  assert.equal(opens,3);
  restarted.close();
});
