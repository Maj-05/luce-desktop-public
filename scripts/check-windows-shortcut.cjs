'use strict';
// Run with Electron in the Windows build job. Use a fresh offline profile.
const {app, BrowserWindow, globalShortcut} = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'luce-shortcut-'));
app.setPath('userData', directory);
const chord = 'Ctrl+Alt+Shift+J';
const settingsFile = path.join(directory, 'settings.json');
fs.writeFileSync(settingsFile, JSON.stringify({settings:{
  protocol:'demo', shortcutEnabled:true, chatShortcut:chord
}}));
process.argv.push('--settings');

async function until(check, label) {
  for (let attempt=0; attempt<150; attempt++) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(label);
}
async function verify() {
  await app.whenReady();
  await until(()=>BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().endsWith('/settings.html')),
    'Settings window did not load');
  const settings = BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/settings.html'));
  const evaluate = script => settings.webContents.executeJavaScript(script);
  await until(()=>evaluate("document.getElementById('shortcut-enabled')?.checked === true"),'Saved shortcut did not load');
  assert.equal(globalShortcut.isRegistered(chord),true);
  await evaluate("document.getElementById('shortcut-enabled').click(); document.getElementById('save').click()");
  await until(()=>!globalShortcut.isRegistered(chord),'Windows shortcut remained registered');
  assert.equal(JSON.parse(fs.readFileSync(settingsFile)).settings.shortcutEnabled,false);
  await until(()=>evaluate("!document.getElementById('pet-fields').disabled"),'Settings form remained busy');
  await evaluate("document.getElementById('shortcut-enabled').click(); document.getElementById('save').click()");
  await until(()=>globalShortcut.isRegistered(chord) && JSON.parse(fs.readFileSync(settingsFile)).settings.shortcutEnabled,
    'Settings did not restore the native shortcut');
  assert.equal(BrowserWindow.getAllWindows().length,2);
  console.log('Windows Electron settings: verified startup registration, disable and re-enable.');
}
require('../src/main.cjs');
verify().then(()=>app.exit(0)).catch(err=>{console.error(err);app.exit(1);});
