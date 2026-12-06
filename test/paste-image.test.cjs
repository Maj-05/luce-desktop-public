'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {pasteDimensions,pastedImage}=require('../src/core/attachments.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQ8qv9DwADUAHlz+IJvAAAAABJRU5ErkJggg==','base64');
test('paste main process enforces size, signature and dimensions before decode',()=>{
  assert.deepEqual(pasteDimensions('image/png',png),{width:1,height:1});
  for(const bytes of [Buffer.alloc(0),Buffer.alloc(4194305),'C:/photo.png',{},null]){
    assert.throws(()=>pasteDimensions('image/png',bytes),/4 MiB/);
  }
  for(const mime of ['image/jpeg','image/webp','image/svg+xml']){
    assert.throws(()=>pasteDimensions(mime,png));
  }
  const large=Buffer.from(png);large.writeUInt32BE(4000001,16);
  assert.throws(()=>pastedImage(large,{}),/400 万/);
  const fake=(pixels,width=1,empty=false)=>({createFromBuffer:()=>({
    isEmpty:()=>empty,getSize:()=>({width,height:1}),toBitmap:()=>Buffer.from(pixels)
  })});
  assert.throws(()=>pastedImage(png,fake([],1,true)),/解码/);
  assert.throws(()=>pastedImage(png,fake([],2)),/解码/);
  assert.throws(()=>pastedImage(png,fake([])),/像素数据/);
  assert.throws(()=>pastedImage(png,fake([255,255,255,255])),/空白/);
  assert.throws(()=>pastedImage(png,fake([0,0,0,0])),/空白/);
  assert.equal(pastedImage(png,fake([0,0,200,255])).data,png.toString('base64'));
});
