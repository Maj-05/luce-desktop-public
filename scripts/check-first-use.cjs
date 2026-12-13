'use strict';
const assert = require('node:assert/strict');
const {existsSync, readFileSync} = require('node:fs');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');

module.exports = async function firstUse({wc, run, until, requests, baseUrl, profile, BrowserWindow}) {
  const file = path.join(profile, 'settings.json');
  assert.equal(existsSync(file), false);
  await until("document.querySelector('#connection').textContent.includes('离线演示')");
  const pet=BrowserWindow.fromWebContents(wc);
  const small=pet.getBounds();
  await run("document.querySelector('#buddy-toggle').click()");
  await until("document.querySelector('#companion').open && document.querySelector('#bond').textContent.includes('好感')");
  assert.ok(pet.getBounds().width>small.width);
  await run("document.querySelector('#buddy-close').click();document.querySelector('#message').value='preserved';document.querySelector('#resize-chat').click()");
  await until("document.querySelector('#resize-chat').textContent==='还原'");
  assert.equal(await run("document.querySelector('#message').value"),'preserved');
  await run("document.querySelector('#close').click()");
  await until("window.innerWidth<=240");
  assert.equal(requests.length,0);
  await run("document.querySelector('#chat-toggle').click();document.querySelector('#message').value='offline example';document.querySelector('#send').click()");
  await until("document.querySelector('#messages').textContent.includes('没有发送网络请求')");
  assert.equal(requests.length, 0);
  await run("document.querySelector('#settings-toggle').click()");
  let settings;
  for (let i=0; i<150 && !settings; i++) {
    settings = BrowserWindow.getAllWindows().find(w => w.webContents !== wc && w.webContents.getURL().endsWith('/settings.html'));
    if (!settings) await delay(50);
  }
  assert.ok(settings, 'Settings button opened the settings window');
  const edit = js => settings.webContents.executeJavaScript(js);
  async function waitFor(js) {
    for (let i=0; i<150; i++) {
      if (await edit(js)) return;
      await delay(50);
    }
    throw Error('Expected settings state: ' + js);
  }
  const set = (id,value,event='input') => edit(`{
    const el=document.getElementById(${JSON.stringify(id)});
    el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));
  }`);
  await waitFor("!document.querySelector('#connection-fields').disabled");
  await require('./check-packaged-pet.cjs')({edit,waitFor,run,until,profile,requests});
  await set('preset','ollama','change');
  await set('base-url',baseUrl);
  await set('model','needs-key');
  const target = await edit("document.querySelector('#destination').textContent");
  assert.ok(target.includes(baseUrl+'/chat/completions') && target.includes('needs-key'));
  assert.equal(requests.length, 0);
  async function probe(status, model, count) {
    await set('model',model);
    await edit("document.querySelector('#test').click()");
    await waitFor("document.querySelector('#test-status').textContent.includes("+JSON.stringify(status)+")");
    const note = await edit("document.querySelector('#test-status').textContent");
    assert.doesNotMatch(note,/private-provider-body-for-test/);
    assert.equal(requests.length,count);
    assert.deepEqual(requests.at(-1).messages,[{role:'user',content:'Reply with OK.'}]);
    assert.equal(requests.at(-1).tools,undefined);
    assert.equal(existsSync(file),false);
  }
  await probe('401','needs-key',1);
  await probe('404','missing-model',2);
  await probe('连接成功','pdf-fixture',3);
  await edit("document.querySelector('#save').click()");
  await waitFor("document.querySelector('#save-status').textContent.includes('已保存')");
  assert.equal(JSON.parse(readFileSync(file)).settings.model,'pdf-fixture');
  assert.equal(requests.length,3);
  await edit("document.querySelector('#cancel').click()");
  await until("document.querySelector('#connection').textContent.includes('pdf-fixture')");
  await run("document.querySelector('#message').value='ordinary first chat';document.querySelector('#send').click()");
  await until("document.querySelector('#messages').textContent.includes('fixture reply')");
  assert.equal(requests.length,4);
  assert.doesNotMatch(JSON.stringify(requests.at(-1)),/offline example|Reply with OK|custom-pet|synthetic-pet|data:image/);
  console.log('Clean profile: offline chat, explicit localhost probe, 401/404 recovery, save and chat passed.');
};
