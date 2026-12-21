import {test} from "node:test";
import assert from "node:assert/strict";
import {encodeResumeDocx} from "../packages/word/export.ts";
import type { ResumeDraft } from "../packages/domain/types.ts";

function storedEntries(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const result = new Map<string,string>();
  let at=0;
  while (view.getUint32(at,true)===0x04034b50) {
    const size=view.getUint32(at+18,true);
    const end=at+30+view.getUint16(at+26,true);
    const name=decoder.decode(bytes.subarray(at+30,end));
    result.set(name,decoder.decode(bytes.subarray(end,end+size)));
    at=end+size;
  }
  return result;
}
test("editable DOCX preserves order, native numbering and links but excludes hidden descendants",()=>{
  const draft: ResumeDraft={id:"fixture",folderId:"synthetic",name:"Word fixture",revision:7,design:{paper:"A4"},children:[
    {id:"work",type:"section",text:"Work",children:[
      {id:"role",type:"role",text:"Engineer",dates:"2024–2026"},
      {id:"list",type:"list",text:"",listStyle:{marker:"decimal"},children:[
        {id:"read",type:"bullet",text:"Read",richText:[{text:"Read",bold:true,href:"https://example.org/?a=1&b=2"}]}
      ]},
      {id:"hidden",type:"section",text:"Hidden",hidden:true,children:[
        {id:"never",type:"paragraph",text:"NEVER_EXPORT",richText:[{text:"NEVER_EXPORT",href:"https://example.invalid/private"}]}
      ]}
    ]},
    {id:"next",type:"section",text:"Education",pageBreakBefore:true}
  ]};
  const {bytes}=encodeResumeDocx(draft);
  const entries=storedEntries(bytes);
  const doc=entries.get("word/document.xml")!;
  const rels=entries.get("word/_rels/document.xml.rels")!;
  assert.ok(doc.indexOf("Engineer")<doc.indexOf("2024–2026"));
  assert.match(doc,/w:numPr/);
  assert.match(doc,/w:tab w:val="right"/);
  assert.match(doc,/w:pageBreakBefore/);
  assert.match(doc,/w:pgSz w:w="11906" w:h="16838"/);
  assert.match(doc,/w:hyperlink/);
  assert.match(rels,/a=1&amp;b=2/);
  assert.doesNotMatch(doc,/NEVER_EXPORT/);
  assert.doesNotMatch(rels,/example.invalid/);
  assert.match(entries.get("word/numbering.xml")!,/w:numFmt w:val="decimal"/);
  assert.deepEqual(bytes,encodeResumeDocx(draft).bytes);
});

test("Word writer recognizes legacy inline typography and keeps relationships editable", () => {
  const { bytes } = encodeResumeDocx({ design: {paper: "Letter"}, children: [
    {id:"body",type:"paragraph",text:"Read **Bold** and [documentation](https://example.org/docs)."}
  ]});
  const entries = storedEntries(bytes);
  assert.match(entries.get("word/document.xml")!, /<w:b\/>/);
  assert.match(entries.get("word/document.xml")!, /<w:pgSz w:w="12240" w:h="15840"/);
  assert.match(entries.get("word/_rels/document.xml.rels")!, /https:\/\/example.org\/docs/);
});
