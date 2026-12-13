'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {NtExecutable,NtExecutableResource,Resource}=require('resedit');
const icon=fs.readFileSync('src/ui/luce.ico');
const sizes=new Map();
for(let i=0;i<icon.readUInt16LE(4);i++){
  const at=6+16*i,offset=icon.readUInt32LE(at+12);
  sizes.set(icon[at]||256,icon.subarray(offset,offset+icon.readUInt32LE(at+8)));
}
assert.equal(sizes.size,10);
for(const exe of process.argv.slice(2)){
  const pe=NtExecutable.from(fs.readFileSync(exe));
  const {entries}=NtExecutableResource.from(pe);
  const groups=Resource.IconGroupEntry.fromEntries(entries);
  const first=groups[0];
  assert.ok(first&&first.icons.length===sizes.size,'Unexpected icon group');
  for(const ref of first.icons){
    const image=entries.find(e=>e.type===3&&e.id===ref.iconID&&e.lang===first.lang);
    assert.ok(image&&Buffer.from(image.bin).equals(sizes.get(ref.width||256)),exe+' icon mismatch at '+ref.width);
  }
  console.log(exe,'matches the Luce ICO:',[...sizes.keys()].join(', '));
}
