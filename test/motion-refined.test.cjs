'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const motion=require('../src/ui/motion-refined.js');
const baseline=[
 [6,1100],[8,1060],[8,1060],[4,700],[5,840],[8,1220],[6,1010],[6,820],[6,1030]
];
test('both direction runs retain the original frames and all action timings match',()=>{
 assert.equal(Object.keys(motion).length,9);
 for(const [i,[row,frames]] of Object.values(motion).entries()){
  assert.equal(row,i);
  if (i===1 || i===2) assert.deepEqual(frames,[120,120,120,120,120,120,120,220]);
  else assert.ok(frames.length>baseline[i][0]);
  assert.ok(frames.every(n=>Number.isInteger(n)&&n>0));
  assert.equal(frames.reduce((a,b)=>a+b),baseline[i][1]);
 }
});
test('refined lossless WebP covers all animation and direction rows',()=>{
 const file=readFileSync('assets/luce-motion-refined.webp');
 assert.equal(file.subarray(12,16).toString(),'VP8L');
 const dims=file.readUInt32LE(21);
 assert.equal((dims&0x3fff)+1,Math.max(...Object.values(motion).map(([,f])=>f.length))*192);
 assert.equal(((dims>>>14)&0x3fff)+1,11*208);
});
