"""Python generates synthetic fixtures only; Node runs the packaged reader."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "docx"))
from test_reader import package

class NodeReaderTest(unittest.TestCase):
    def test_packaged_worker(self):
        cases = [
            (package(extra=[('word/comments.xml','private'),('word/_rels/document.xml.rels','external')]), 'Hello & 世界'),
            (package(text='A</w:t></w:r></w:p><w:p><w:r><w:t>B'), 'A\nB'),
            (package(prefix='<!DOCTYPE d>'), None), (package(text='<broken>'), None),
            (package('x'*12001), None), (package('x'*530000), None),
            (package(extra=[(str(i),'') for i in range(128)]), None),
            (package(extra=[('word/vbaProject.bin','fixture')]), None),
            (package(content_type='macro'), None), (b'bad zip', None),
            (package(extra=[('huge',b'x'*(8*1024*1024))]), None)
        ]
        encrypted=bytearray(package())
        encrypted[encrypted.index(b'PK\x01\x02')+8] |= 1
        cases.append((encrypted,None))
        script="""const {preview}=require(process.argv[1]);
          (async()=>{for(const [data,want] of JSON.parse(require('fs').readFileSync(0,'utf8'))){
            let value=null;try{value=await preview(Buffer.from(data,'base64'));}catch{}
            require('assert/strict').equal(value,want);
          }})().catch(e=>{console.error(e);process.exitCode=1});"""
        subprocess.run(['node','-e',script,os.environ.get('DOCX_WORKER',str(Path(__file__).resolve().parent))],
                       input=json.dumps([(base64.b64encode(data).decode(),want) for data,want in cases]),text=True,check=True)
