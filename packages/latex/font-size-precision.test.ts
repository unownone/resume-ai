import {test} from "node:test";
import assert from "node:assert/strict";
import {latexZip} from "./index.ts";
import {parseTexProject,readTexZip} from "./project-import.ts";
import {portableInlineSizeValue} from "./inline-size.ts";
import type {ResumeDraft} from "../domain/types.ts";
test("native physical font sizes preserve source's fourth decimal without changing layout length precision",async()=>{
 const draft:Pick<ResumeDraft,"children"|"design">={design:{font:"Noto Sans",size:11,gap:4,margin:16,paper:"A4",align:"left",color:"#123456",
  typography:{date:{size:9.9626,italic:true}}},
  children:[{id:"title",type:"header",text:"SAMPLE",typography:{size:24.7871,lineHeight:1}},
    {id:"body",type:"paragraph",text:"Ordinary exact source and scoped label.",typography:{size:9.9626,lineHeight:1.2,spaceBefore:2.1234},
      richText:[{text:"Ordinary exact source and "},{text:"scoped label.",bold:true,sizePt:11.9552}]},
    {id:"role",type:"role",text:"Role",dates:"2021–2026",typography:{size:9.9626,lineHeight:1.2}}]};
 const archive=await readTexZip(latexZip(draft)),source=new TextDecoder().decode(archive.get("main.tex")!);
 assert.match(source,/\\fontsize\{24\.7871bp\}\{24\.787bp\}/);
 assert.match(source,/\\fontsize\{9\.9626bp\}\{11\.955bp\}/);
 assert.match(source,/\\fontsize\{9\.9626bp\}\{13\.948bp\}/);
 assert.match(source,/\\vspace\{2\.123bp\}/,"non-font dimensions remain unchanged");
 assert.match(source,/\\ResumeAIRunSize\{11\.9552bp\}/);
 const parsed=parseTexProject(archive);
 assert(!parsed.issues.some(i=>i.kind==="missing-content"),JSON.stringify(parsed.issues));
 assert.equal(parsed.nodes.find(n=>n.text==="Ordinary exact source and scoped label.")?.richText?.find(r=>r.text==="scoped label.")?.sizePt,11.9552);
});
test("inline scalar permits only bounded four-decimal physical sizes, including legacy spelling",()=>{
 for(const s of ["6bp","8.962bp","9.9626bp","60.0000bp"])assert.equal(portableInlineSizeValue(s),Number(s.slice(0,-2)));
 for(const s of ["9.96264bp","5.9999bp","60.0001bp","9.9626pt","1e1bp","9.9626bp\\relax"])assert.equal(portableInlineSizeValue(s),undefined);
});
