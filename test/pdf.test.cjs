'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {fixturePdf,line}=require('../fixtures/pdf.cjs');
const {inspectPdf,validateRange}=require('../src/core/pdf.cjs');
const sample=fixturePdf([line('first'),line('second'),line('third')]);

test('PDFium counts pages without returning text and extracts only the selected range',async()=>{
  assert.deepEqual(await inspectPdf(sample),{pages:3});
  assert.deepEqual(await inspectPdf(sample,[2,3]),{pages:3,text:'second\n\nthird'});
  for(const range of [[0,1],[2,1],[1,9],[2,201],['1',1],[1.5,2]])assert.throws(()=>validateRange(...range),/页码/);
  await assert.rejects(inspectPdf(sample,[3,4]),/总页数/);
});

test('ordinary visible text only: scans, covered, clipped, white, transparent-mode and off-page text fail closed',async()=>{
  for(const [page,reason] of [
    ['',/扫描件/],['q 1 0 0 1 0 0 cm BI /W 1 /H 1 /CS /G /BPC 8 ID x EI Q',/扫描件/],
    [line('covered')+' 0 0 400 600 re f',/复杂版式/],
    ['0 0 10 10 re W n '+line('clipped'),/复杂版式/],
    ['1 g '+line('white'),/复杂版式/],[line('hidden').replace('14 Tf','14 Tf 3 Tr'),/复杂版式/],
    [line('outside').replace('40 500','900 500'),/复杂版式/]
  ]) await assert.rejects(inspectPdf(fixturePdf([page]),[1,1]),reason);
});

test('PDF parser rejects encrypted, malformed, oversized, excessive pages and text',async()=>{
  const encrypted=Buffer.from(readFileSync(require.resolve('../fixtures/encrypted-pdf.b64'),'utf8'),'base64');
  await assert.rejects(inspectPdf(encrypted),/加密/);
  await assert.rejects(inspectPdf(Buffer.from('not PDF')),/普通 PDF/);
  await assert.rejects(inspectPdf(sample.subarray(0,-9)),/损坏/);
  await assert.rejects(inspectPdf(Buffer.from('%PDF-1.7\ninvalid\n%%EOF')),/损坏/);
  await assert.rejects(inspectPdf(Buffer.alloc(4*1024*1024+1)),/4 MiB/);
  await assert.rejects(inspectPdf(fixturePdf(Array(201).fill(''))),/200 页/);
  // Multiple in-bounds lines exceed the combined range limit.
  const lines=Array.from({length:40},(_,i)=>line('a'.repeat(51)).replace('14 Tf','8 Tf').replace('40 500','40 '+(580-14*i))).join('\n');
  await assert.rejects(inspectPdf(fixturePdf(Array(8).fill(lines)),[1,8]),/16,000/);
});

test('PDF jobs can time out or be aborted and the next job still works',async()=>{
  await assert.rejects(inspectPdf(sample,[1,1],undefined,{timeout:1}),/超时/);
  const cancel=new AbortController();
  const waiting=inspectPdf(sample,[1,1],cancel.signal);
  setImmediate(()=>cancel.abort());
  await assert.rejects(waiting,/取消|abort/i);
  assert.equal((await inspectPdf(sample,[2,2])).text,'second');
});

test('the actual worker extracts without host file, network, environment or action APIs',()=>{
  const module=new WebAssembly.Module(readFileSync(require.resolve('@embedpdf/pdfium/pdfium.wasm')));
  const bytes=fixturePdf([line('permitted')],'/OpenAction 6 0 R',[
    '<< /S /URI /URI (https://example.invalid/unused) >>',
    '<< /Type /Filespec /F (file:///unused) >>'
  ]);
  let reply;
  const source=readFileSync(require.resolve('../src/pdf/worker.cjs'),'utf8');
  vm.runInNewContext(source,{require:name=>{
    assert.equal(name,'node:worker_threads');
    return {workerData:{bytes,range:[1,1],module},parentPort:{postMessage:r=>{reply=r;}}};
  }},{timeout:5000});
  assert.equal(reply.result.text,'permitted');
});
