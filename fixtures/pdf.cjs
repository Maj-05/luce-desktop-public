'use strict';
function fixturePdf(contents, extraCatalog='', extraObjects=[]) {
  const pages=contents.map((_,i)=>4+i*2);
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R '+extraCatalog+' >>',
    '<< /Type /Pages /Kids ['+pages.map(n=>n+' 0 R').join(' ')+'] /Count '+pages.length+' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  for (const [i,content] of contents.entries()){
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 600] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(pages[i]+1)+' 0 R >>');
    objects.push('<< /Length '+Buffer.byteLength(content,'latin1')+' >>\nstream\n'+content+'\nendstream');
  }
  objects.push(...extraObjects);
  let pdf='%PDF-1.7\n';
  const offsets=[0];
  for (const [i,object] of objects.entries()){
    offsets.push(pdf.length);
    pdf+=(i+1)+' 0 obj\n'+object+'\nendobj\n';
  }
  const xref=pdf.length;
  pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n';
  for(const offset of offsets.slice(1))pdf+=String(offset).padStart(10,'0')+' 00000 n \n';
  pdf+='trailer\n<< /Root 1 0 R /Size '+offsets.length+' >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(pdf,'latin1');
}
const line=text=>'BT /F1 14 Tf 40 500 Td ('+text+') Tj ET';
module.exports={fixturePdf,line};
