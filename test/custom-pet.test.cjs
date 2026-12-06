'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs/promises'), os=require('node:os'), path=require('node:path');
const {crc32}=require('node:zlib');
const {decode,encode,WIDTH,HEIGHT,LIMIT}=require('../src/core/pet-png.cjs');
const {inspect,petStore}=require('../src/core/pet-store.cjs');
const stride=WIDTH*4+1;
const empty=()=>Buffer.alloc(stride*HEIGHT);
function mark(buf,row,col){
  const offset=(row*208+180)*stride+1+(col*192+96)*4;
  buf.set([17,83,151,255],offset);
}
test('blank template is transparent in all 88 cells; arrows, holes and surplus columns are distinct',async()=>{
  const shipped=await fs.readFile(path.join(__dirname,'../assets/pet-template.png'));
  assert.ok(shipped.equals(encode(empty())));
  assert.throws(()=>decode(shipped),/待机/);
  const rows=empty();mark(rows,0,2);mark(rows,0,7);mark(rows,2,7);mark(rows,9,5);
  const png=encode(rows), got=decode(png);
  assert.deepEqual(got.cells,[[2],[],[7],[],[],[],[],[],[],[5],[]]);
  assert.ok(got.bytes.equals(png));
  for(const filter of [1,2,3,4]){
    const filtered=Buffer.from(rows), y=180, start=y*stride;
    // Prior row is clear; encode this row from the original neighbors.
    filtered[start]=filter;
    for(let i=0;i<stride-1;i++){
      const a=i>=4?rows[start+1+i-4]:0;
      filtered[start+1+i]-=filter===2?0:filter===3?a>>1:a;
    }
    assert.ok(decode(encode(filtered)).bytes.equals(png));
  }
});
test('invalid headers, corruption, opacity, trailing bytes and bounds refuse import',()=>{
  const b=empty();mark(b,0,0);const p=encode(b);
  const altered=Buffer.from(p);altered.writeUInt32BE(1024,16);altered.writeUInt32BE(crc32(altered.subarray(12,29)),29);
  assert.throws(()=>decode(altered),/画布/);
  assert.throws(()=>decode(p.subarray(0,-5)),/PNG/);
  assert.throws(()=>decode(Buffer.concat([p,Buffer.alloc(1)])),/PNG/);
  assert.throws(()=>decode(Buffer.alloc(LIMIT+1)),/PNG/);
  const wrong=Buffer.from(p);wrong[43]^=1;assert.throws(()=>decode(wrong),/PNG/);
  for(let y=0;y<HEIGHT;y++)for(let x=0;x<WIDTH;x++)b[y*stride+4+x*4]=255;
  assert.throws(()=>decode(encode(b)),/透明背景/);
  assert.throws(()=>decode(encode(Buffer.alloc(stride*HEIGHT+1))),/PNG/);
});
test('selected PNG stays a draft until apply, survives restart, restore removes stored copy',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pet-import-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const src=path.join(dir,'drawing.png'),dest=path.join(dir,'profile'),rows=empty();mark(rows,0,0);
  await fs.writeFile(src,encode(rows));const store=petStore(dest);
  const p=await inspect(src), old=store.stage(p);store.discard();
  await assert.rejects(store.apply(old.id),/过期/);assert.equal(store.current(),null);
  const draft=store.stage(p);await store.apply(draft.id);
  assert.deepEqual(await fs.readdir(dest),['custom-pet.png']);
  const second=petStore(dest);await second.load();assert.deepEqual(second.current(),store.current());
  await second.restore();assert.deepEqual(await fs.readdir(dest),[]);assert.ok(await fs.stat(src));
});
