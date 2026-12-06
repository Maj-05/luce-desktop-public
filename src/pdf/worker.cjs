'use strict';
// Only this fixed WebAssembly module sees the PDF. No module loader, filesystem,
// network, action handlers or form environment is exposed to WebAssembly.
const {parentPort, workerData} = require('node:worker_threads');

function loadEngine(module) {
  let api;
  const memory = () => new Uint8Array(api.memory.buffer);
  const denied = () => -1;
  const env = {
    __proto__:null,
    _emscripten_memcpy_js(dest, src, count) { memory().copyWithin(dest, src, src + count); },
    emscripten_resize_heap() { throw Error('PDF 解析内存超限。'); },
    emscripten_date_now: () => 0,
    _tzset_js() {}, _localtime_js: denied, _gmtime_js: denied
  };
  const wasi = {
    __proto__:null,
    environ_sizes_get(count, size) {
      const view = new DataView(api.memory.buffer);
      view.setUint32(count, 0, true); view.setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0
  };
  for (const item of WebAssembly.Module.imports(module)) {
    if (item.module === 'env') {
      if (/^invoke_[vi]+$/.test(item.name)) {
        env[item.name] = (index, ...args) => api.__indirect_function_table.get(index)(...args);
      } else if (item.name.startsWith('__syscall_')) env[item.name] = denied;
      else if (['_abort_js','__assert_fail','_emscripten_throw_longjmp'].includes(item.name)) {
        env[item.name] = () => { throw Error('PDF 损坏或超出解析限制。'); };
      }
    } else if (item.module === 'wasi_snapshot_preview1' && item.name.startsWith('fd_')) {
      wasi[item.name] = () => 8; // WASI BADF, including stdout/stderr.
    }
    // An unknown import makes instantiation fail closed.
  }
  api = new WebAssembly.Instance(module, {__proto__:null,env, wasi_snapshot_preview1:wasi}).exports;
  api.__wasm_call_ctors();
  api.PDFiumExt_Init();
  return api;
}

const complex = '所选页含有图层、遮盖、不可见文字或复杂版式，无法可靠提取。';
function pageText(api, page, remaining, scratch) {
  const view = new DataView(api.memory.buffer);
  if (api.FPDFPage_GetAnnotCount(page) || api.FPDFPage_GetRotation(page)) throw Error(complex);
  const count = api.FPDFPage_CountObjects(page);
  if (count < 0 || count > 4000) throw Error('PDF 页面复杂度超限。');
  let hasText=false, hasOther=false;
  for (let i=0; i<count; i++) {
    const object=api.FPDFPage_GetObject(page,i);
    if (api.FPDFPageObj_GetType(object)!==1) { hasOther=true; continue; }
    hasText=true;
    const clip=api.FPDFPageObj_GetClipPath(object);
    if (!api.FPDFPageObj_GetIsActive(object,scratch) || !view.getInt32(scratch,true) || api.FPDFTextObj_GetTextRenderMode(object)!==0 || api.FPDFPageObj_CountMarks(object)!==0 ||
        (clip && api.FPDFClipPath_CountPaths(clip)>0) || api.FPDFPageObj_HasTransparency(object) ||
        !api.FPDFPageObj_GetFillColor(object,scratch,scratch+4,scratch+8,scratch+12) ||
        view.getUint32(scratch+12,true)!==255 ||
        Math.max(...[0,4,8].map(n=>view.getUint32(scratch+n,true)))>200) throw Error(complex);
  }
  if (!hasText) throw Error('所选页是扫描件、空白页或没有可提取文字；暂不支持 OCR。');
  if (hasOther || !api.FPDF_GetPageBoundingBox(page,scratch)) throw Error(complex);
  const [left,top,right,bottom]=[0,4,8,12].map(n=>view.getFloat32(scratch+n,true));
  const textPage=api.FPDFText_LoadPage(page);
  if (!textPage) throw Error('PDF 文字页损坏。');
  try {
    const chars=api.FPDFText_CountChars(textPage);
    if (chars>remaining) throw Error('PDF 提取文字超过 16,000 字符，请缩小页码范围。');
    let value='';
    for(let i=0;i<chars;i++){
      const code=api.FPDFText_GetUnicode(textPage,i);
      if (!code || code>0x10ffff || api.FPDFText_HasUnicodeMapError(textPage,i)===1) throw Error(complex);
      const ch=String.fromCodePoint(code);
      if (!/\s/u.test(ch)) {
        if (!api.FPDFText_GetCharBox(textPage,i,scratch,scratch+8,scratch+16,scratch+24)) throw Error(complex);
        const [l,r,b,t]=[0,8,16,24].map(n=>view.getFloat64(scratch+n,true));
        if (!(r>l && t-b>=1)) throw Error('所选页含无法验证的字形，请嵌入字体后重新导出 PDF。');
        if (!(l>=left && r<=right && b>=bottom && t<=top)) throw Error(complex);
      }
      value+=ch;
    }
    value=value.replace(/\r\n?/g,'\n');
    if (!value.trim()) throw Error('所选页无文字，暂不支持 OCR。');
    if (/[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cs}]/u.test(value) || /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(value)) throw Error(complex);
    return value;
  } finally { api.FPDFText_ClosePage(textPage); }
}

function extract({bytes, range, module}) {
  const api=loadEngine(module);
  const ptr=api.malloc(bytes.length);
  if (!ptr) throw Error('PDF 解析内存超限。');
  new Uint8Array(api.memory.buffer).set(bytes,ptr);
  const doc=api.FPDF_LoadMemDocument(ptr,bytes.length,0);
  if (!doc) throw Error(api.FPDF_GetLastError()===4?'不支持加密或需要密码的 PDF。':'无法读取 PDF，文件可能已损坏。');
  if (api.EPDF_IsEncrypted(doc)) throw Error('不支持加密或需要密码的 PDF。');
  if (!api.FPDF_DocumentHasValidCrossReferenceTable(doc)) throw Error('PDF 结构损坏，无法可靠提取。');
  const pages=api.FPDF_GetPageCount(doc);
  if (pages<1 || pages>200) throw Error('仅支持 1 至 200 页的 PDF。');
  if (!range) return {pages};
  const [first,last]=range;
  if (last>pages) throw Error('页码超过文档总页数。');
  const scratch=api.malloc(32);
  if(!scratch)throw Error('PDF 解析内存超限。');
  let text='';
  for (let n=first;n<=last;n++) {
    const page=api.FPDF_LoadPage(doc,n-1);
    if (!page) throw Error('所选 PDF 页面损坏。');
    try {
      if (text) text+='\n\n';
      text+=pageText(api,page,16000-text.length,scratch);
      if(text.length>16000)throw Error('PDF 提取文字超过 16,000 字符，请缩小页码范围。');
    } finally { api.FPDF_ClosePage(page); }
  }
  return {pages,text};
}
try { parentPort.postMessage({result:extract(workerData)}); }
catch (err) {
  const message=String(err.message);
  parentPort.postMessage({error:/^(PDF |所选|不支持加密|无法读取 PDF|页码超过|仅支持)/.test(message)?message:'无法安全解析此 PDF。'});
}
