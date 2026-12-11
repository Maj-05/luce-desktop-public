'use strict';
const {parentPort,workerData}=require('node:worker_threads');
const {Open}=require('unzipper');
const sax=require('sax');
const {inflateRawSync,crc32}=require('node:zlib');
const XML_LIMIT=512*1024;
function reject(){throw Error('Unsupported document');}

async function parts(bytes){
  const end=bytes.length-22;
  if(end<0 || bytes.readUInt32LE(end)!==0x06054b50 || bytes.readUInt32LE(end+4)!==0 || bytes.readUInt16LE(end+20)!==0)reject();
  const count=bytes.readUInt16LE(end+10),central=bytes.readUInt32LE(end+16);
  if(!count || count>128 || count!==bytes.readUInt16LE(end+8) || end-central!==bytes.readUInt32LE(end+12) || end-central>65536)reject();
  const archive=await Open.buffer(bytes,{tailSize:22});
  const names=new Set(), result=new Map();
  let total=0, cursor=central;
  for(const file of archive.files){
    const name=file.path.toLowerCase();
    total+=file.uncompressedSize;
    if(bytes.readUInt32LE(cursor)!==0x02014b50 || file.diskNumber || names.has(name) || total>8*1024*1024 ||
       file.flags & ~0x808 || ![0,8].includes(file.compressionMethod) || name.endsWith('vbaproject.bin'))reject();
    cursor+=46+file.fileNameLength+file.extraFieldLength+file.fileCommentLength;
    names.add(name);
    if(!['[Content_Types].xml','word/document.xml'].includes(file.path))continue;
    const at=file.offsetToLocalFileHeader;
    if(file.uncompressedSize>XML_LIMIT || at+30>central || bytes.readUInt32LE(at)!==0x04034b50 ||
       bytes.readUInt16LE(at+6)!==file.flags || bytes.readUInt16LE(at+8)!==file.compressionMethod)reject();
    const nameEnd=at+30+bytes.readUInt16LE(at+26);
    if(!bytes.subarray(at+30,nameEnd).equals(file.pathBuffer))reject();
    const start=nameEnd+bytes.readUInt16LE(at+28);
    if(start+file.compressedSize>central)reject();
    const input=bytes.subarray(start,start+file.compressedSize);
    const xml=file.compressionMethod===8?inflateRawSync(input,{maxOutputLength:XML_LIMIT}):input;
    if(xml.length!==file.uncompressedSize || crc32(xml)!==file.crc32)reject();
    result.set(file.path,new TextDecoder('utf-8',{fatal:true}).decode(xml));
  }
  if(cursor!==end || names.size!==count || result.size!==2)reject();
  return result;
}
function parse(xml,onOpen,onClose,onText){
  const parser=sax.parser(true,{xmlns:true,strictEntities:true});
  let depth=0;
  parser.ondoctype=parser.onsgmldeclaration=parser.onerror=reject;
  parser.onopentag=node=>{if(++depth>64)reject();onOpen(node);};
  parser.onclosetag=()=>{onClose();depth--;};
  parser.ontext=parser.oncdata=onText;
  parser.write(xml).close();
}
async function read(bytes){
  const files=await parts(bytes);
  let matches=0;
  parse(files.get('[Content_Types].xml'),node=>{
    if(node.uri==='http://schemas.openxmlformats.org/package/2006/content-types' && node.local==='Override' &&
       node.attributes.PartName?.value==='/word/document.xml'){
      if(node.attributes.ContentType?.value!=='application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml')reject();
      matches++;
    }
  },()=>{},()=>{});
  if(matches!==1)reject();
  const word='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const stack=[];
  let text='';
  let hasTable=false;
  function append(value){if(value.length+text.length>12000)reject();text+=value;}
  parse(files.get('word/document.xml'),node=>{
    if(node.uri===word && ['vanish','webHidden','specVanish'].includes(node.local))reject();
    stack.push(node.uri===word?node.local:'?');
    if(stack.join('/')==='document/body/tbl')hasTable=true;
  },()=>{
    if(stack.join('/')==='document/body/p')append('\n');
    stack.pop();
  },value=>{if(stack.join('/')==='document/body/p/r/t')append(value);});
  if(!text.trim()&&hasTable)return {error:'table-without-paragraphs'};
  if(!text.trim())reject();
  return {text:text.replace(/\n+$/,''),hasTable};
}
read(Buffer.from(workerData)).then(result=>parentPort.postMessage(result),()=>parentPort.postMessage({error:true}));
