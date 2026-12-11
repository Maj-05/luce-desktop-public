'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

async function check(resources) {
  const asar = await import('@electron/asar');
  const archive = path.join(resources,'app.asar');
  const hashes = b => createHash('sha256').update(b).digest('hex');
  for (const entry of asar.listPackage(archive)) {
    const name = entry.replace(/\\/g,'/').replace(/^\//,'');
    const archiveName = path.normalize(name);
    const stat = asar.statFile(archive, archiveName, false);
    if (stat.files) continue;
    assert.ok(!stat.link, 'Unexpected application link: '+name);
    if (name === 'package.json' || name === 'node_modules/image-size/package.json') {
      const packaged = JSON.parse(asar.extractFile(archive,archiveName,false));
      const expected = JSON.parse(fs.readFileSync(path.join(__dirname,'..',name)));
      for (const field of name === 'package.json' ? ['scripts','devDependencies','build'] : ['scripts','keywords']) delete expected[field];
      assert.ok(JSON.stringify(packaged) === JSON.stringify(expected),'Unexpected packaged metadata: '+name);
      continue;
    }
    assert.ok(/^(?:src\/|assets\/(?:luce\.png|luce-motion-refined\.webp|pet-template\.png)$|README\.md$|ASSETS\.md$|LICENSE$|THIRD-PARTY\.md$|node_modules\/image-size\/)/.test(name),'Unexpected application file: '+name);
    const source = path.join(__dirname,'..',name);
    assert.equal(hashes(asar.extractFile(archive,archiveName,false)), hashes(fs.readFileSync(source)), 'Changed application file: '+name);
  }
  const files = dir => fs.readdirSync(dir,{withFileTypes:true}).flatMap(item=>
    item.isDirectory() ? files(path.join(dir,item.name)) : [path.join(dir,item.name)]);
  const allowed = new Set(['app.asar','app.asar.unpacked/src/native/LuceRegion.cs','app.asar.unpacked/src/core/pet-png.cjs',
    'default_app.asar','elevate.exe','licenses/NSIS-COPYING.txt','licenses/electron-LICENSE.txt','licenses/image-size-LICENSE.txt',
    'pdf/worker.cjs','pdf/pdfium.wasm','pdf/licenses/LICENSE','pdf/licenses/LICENSE.pdfium']);
  for(const [name,source] of require('./docx-resources.cjs').inventory()){
    allowed.add(name);
    assert.equal(hashes(fs.readFileSync(path.join(resources,name))),hashes(fs.readFileSync(source)),name);
  }
  for (const file of files(resources)) {
    const relative = path.relative(resources,file).split(path.sep).join('/');
    assert.ok(allowed.has(relative),'Unexpected resource: '+relative);
  }
  // NSIS 3.0.4.1 adds this upstream helper when it finalizes the portable archive.
  assert.equal(hashes(fs.readFileSync(path.join(resources,'elevate.exe'))),
    '9b1fbf0c11c520ae714af8aa9af12cfd48503eedecd7398d8992ee94d1b4dc37','Unexpected NSIS helper');
  for (const name of ['LICENSE','ASSETS.md','THIRD-PARTY.md']) {
    assert.equal(hashes(asar.extractFile(archive,name)),hashes(fs.readFileSync(path.join(__dirname,'..',name))),name);
  }
  assert.equal(hashes(fs.readFileSync(path.join(resources,'licenses/NSIS-COPYING.txt'))),
    hashes(fs.readFileSync(path.join(__dirname,'../notices/NSIS-COPYING.txt'))));
  const notices = [
    ['../LICENSES.chromium.html', null],
    ['licenses/electron-LICENSE.txt','electron/LICENSE'],
    ['licenses/image-size-LICENSE.txt','image-size/LICENSE'],
    ['pdf/licenses/LICENSE','@embedpdf/pdfium/LICENSE'],
    ['pdf/licenses/LICENSE.pdfium','@embedpdf/pdfium/LICENSE.pdfium'],
    ['pdf/pdfium.wasm','@embedpdf/pdfium/dist/pdfium.wasm']
  ];
  for (const [file, source] of notices) {
    const contents=fs.readFileSync(path.join(resources,file));
    assert.ok(contents.length,'Missing notice or resource: '+file);
    if(source) assert.equal(hashes(contents),hashes(fs.readFileSync(path.join(__dirname,'../node_modules',source))),file);
  }
  console.log('Verified packaged application inventory, source bytes and dependency notices.');
}
check(process.argv[2]).catch(err=>{ console.error(err.message); process.exitCode=1; });
