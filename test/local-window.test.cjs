'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {localPage,authorized,fit}=require('../src/core/local-window.cjs');
test('same Windows file, distinct URL spelling reproduces the old denial',()=>{
  const expected=pathToFileURL('C:\\Users\\测试 用户\\AppData\\Local\\Temp\\Luce(1)\\resources\\app.asar\\src\\ui\\index.html',{windows:true}).href;
  const actual=expected.replace('C:','c:').replace('(','%28').replace(')','%29');
  assert.notEqual(actual,expected);
  assert.ok(localPage(actual,expected,true));
  for(const other of [actual+'?',actual+'#',actual+'?token=1',actual.replace('index','settings'),
    actual.replace('users','USERS').replace('Users','USERS'),actual.replace('/src/','/src%2f'),
    actual.replace('/ui/','/ui/bad/../'),actual.replace('/ui/','/ui/%2e/'),actual.replace('file:///','file://host/'),
    'about:blank','https://example.invalid/index.html',null])assert.equal(localPage(other,expected,true),false);
});
test('foreign window or subframe cannot use the same document URL',()=>{
  const url='file:///C:/Luce/index.html',frame={url},webContents={mainFrame:frame};
  const w={webContents,isDestroyed:()=>false};
  assert.equal(authorized({sender:webContents,senderFrame:{url}},w,url),false);
  assert.equal(authorized({sender:{},senderFrame:frame},w,url),false);
  assert.equal(authorized({sender:webContents,senderFrame:null},w,url),false);
  assert.ok(authorized({sender:webContents,senderFrame:frame},w,url));
});
test('fit uses logical work area including a negative origin and different taskbar insets',()=>{
  const a={x:-640,y:31,width:640,height:430};
  assert.deepEqual(fit({x:-236,y:212},a,{width:680,height:590}),a);
  assert.deepEqual(fit({x:-400,y:20},a,{width:236,height:276}),{x:-400,y:31,width:236,height:276});
});
