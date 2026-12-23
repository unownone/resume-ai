import {test} from "node:test";import assert from "node:assert/strict";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {provePdfSourceSpaces,proposePdfExplicitSpaces,applyPdfExplicitSpaces} from "./pdf-explicit-space-review.ts";
import {validateRichText} from "../packages/domain/rich-text.ts";
import {stageImport} from "../server/import-evidence.ts";
const face={font:"Noto Sans",weight:400,italic:false},raw="one two linked words final sentence gap";
function fixture(){
 const row={sourceId:"r",page:1,kind:"paragraph" as const,runs:[{text:"one two "},{text:"linked words",link:{href:"https://example.test",evidence:"exact-annotation-span" as const}},{text:" final sentence gap"}],observedFont:"NotoSans-Regular"};
 const b=[40,90,230,100] as [number,number,number,number];
 const source:PdfFontEvidence={evidence:{format:"pdf",rows:[row]},pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:[{sourceId:"r",bbox:b,measuredSizePt:10}]}],warnings:[],observedFaceNames:{r:"NotoSans-Regular"},visualEvidence:{pages:[],rows:{r:[
  {text:"one two",bbox:[40,90,75,100],start:0,end:7,sizePt:10,faceName:"NotoSans-Regular",paintIndex:1,wordAdvances:[{offset:3,em:.234}]},
  {text:"linked words",bbox:[77.34,90,140,100],start:8,end:20,sizePt:10,faceName:"NotoSans-Regular",paintIndex:2,wordAdvances:[{offset:14,em:.234}]},
  {text:"final sentence gap",bbox:[142.34,90,230,100],start:21,end:39,sizePt:10,faceName:"NotoSans-Regular",paintIndex:3,wordAdvances:[{offset:26,em:.338},{offset:35,em:.234}]}
 ]}}};
 source.visualEvidence!.rows.r[2].end=raw.length;
 const stage=stageImport(source.evidence),node=stage.children[0];node.typography={...face,size:10};
 const m={sourceId:"r",blockId:node.id,text:raw,face,sizePt:10,naturalSpacePt:2.6,naturalWidthPt:190.52};
 return {source,stage,m};
}
test("all exact lexical blanks preserve individual adjusted and sentence advances; exact same source hyperlink remains contiguous through linked space",()=>{
 const {source,stage,m}=fixture(),proof=provePdfSourceSpaces(source,"r");assert.ok(proof);
 assert.equal(proof.spaces.length,6);assert.equal(proof.spaces.filter(x=>x.basis==="adjacent-operator-gap").length,2);
 assert.equal(proof.spaces.find(x=>x.offset===26)?.spacePt,3.38);
 const p=proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[m]);assert.equal(p.length,1);
 assert.equal(p[0].unrepresentableLinked.length,0);assert.equal(p[0].spaces.length,6);assert.equal(p[0].runs.map(r=>r.text).join(""),raw);
 assert.deepEqual(p[0].runs.filter(r=>r.href),[{text:"linked",href:"https://example.test"},{text:" ",href:"https://example.test",spacePt:2.34},{text:"words",href:"https://example.test"}]);
 assert(p[0].runs.some(r=>r.spacePt===3.38));assert.deepEqual(validateRichText(p[0].runs,raw),p[0].runs);
});
test("incomplete/mixed-baseline operator evidence and width mismatch fail closed",()=>{
 const {source,stage,m}=fixture();
 assert.deepEqual(proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[{...m,naturalWidthPt:200}]),[]);
 source.visualEvidence!.rows.r[1].paintIndex=undefined;assert.equal(provePdfSourceSpaces(source,"r"),undefined);
 const x=fixture();x.source.visualEvidence!.rows.r[2].bbox[3]+=.5;assert.equal(provePdfSourceSpaces(x.source,"r"),undefined);
 const y=fixture();y.source.visualEvidence!.rows.r[2].wordAdvances!.pop();assert.equal(provePdfSourceSpaces(y.source,"r"),undefined);
});
test("a linked boundary with no single exact original annotation label remains disclosed but unmodified",()=>{
 const {source,m}=fixture(),row=source.evidence.rows[0],link=row.runs[1].link!;
 row.runs.splice(1,1,{text:"linked",link},{text:" ",link},{text:"words",link});
 const stage=stageImport(source.evidence),node=stage.children[0];node.typography={...face,size:10};
 const proof=provePdfSourceSpaces(source,"r");assert.ok(proof);
 const linked=proof.spaces.find(x=>x.linked)!;assert.equal(linked.href,undefined);
 const p=proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[m]);assert.equal(p.length,1);
 assert.equal(p[0].unrepresentableLinked.length,1);
 assert(!p[0].runs.some(r=>r.href&&r.spacePt!==undefined));
 assert.equal(p[0].runs.map(r=>r.text).join(""),raw);
});
test("complete per-word independent subpixel proof explains aggregate glyph residual without changing exact source spaces",()=>{
 const text="one two three four five six seven eight",wordTokens=[...text.matchAll(/\S+/gu)];
 const lexical=wordTokens.map((w,i)=>({start:w.index!,end:w.index!+w[0].length,text:w[0],widthPt:10,leftPt:40+i*12.34,rightPt:50+i*12.34,faceName:"NotoSans-Regular",sizePt:10,paintIndex:1}));
 const w=lexical.at(-1)!.rightPt-40;
 const row={sourceId:"full",page:1,kind:"paragraph" as const,runs:[{text}],observedFont:"NotoSans-Regular"};
 const source:PdfFontEvidence={evidence:{format:"pdf",rows:[row]},pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:[{sourceId:"full",bbox:[40,90,40+w,100],measuredSizePt:10}]}],warnings:[],
  visualEvidence:{pages:[],rows:{full:[{text,start:0,end:text.length,bbox:[40,90,40+w,100],faceName:"NotoSans-Regular",sizePt:10,paintIndex:1,
   wordAdvances:Array.from(text.matchAll(/ /g),s=>({offset:s.index!,em:.234}))}]},lexicalWords:{full:lexical}}};
 const stage=stageImport(source.evidence);stage.children[0].typography={...face,size:10};
 const m={sourceId:"full",blockId:stage.children[0].id,text,face,sizePt:10,naturalWidthPt:97.56,naturalSpacePt:2.6,
  words:wordTokens.map(x=>({start:x.index!,end:x.index!+x[0].length,text:x[0],widthPt:9.92,face,sizePt:10}))};
 assert.deepEqual(proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[{...m,words:undefined}]),[]);
 const proposal=proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[m]);
 assert.equal(proposal.length,1);assert.equal(proposal[0].spaces.length,7);
 assert.equal(proposal[0].wordEvidence?.basis,"complete-word-advances");assert.equal(proposal[0].wordEvidence?.maxWordDeltaPt,.08);
 assert.equal(proposal[0].wordEvidence?.nonspaceResidualPt,-.64);assert.equal(proposal[0].wordEvidence?.predictedResidualPt,-.64);
 assert(proposal[0].runs.filter(r=>r.spacePt!==undefined).every(r=>r.spacePt===2.34));
 const wrong=structuredClone(m);wrong.words[0].widthPt=9.8;assert.deepEqual(proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[wrong]),[]);
 assert.deepEqual(proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[{...m,naturalWidthPt:97.82}]),[]);
 const corrupt=structuredClone(source);corrupt.visualEvidence!.lexicalWords!.full[0].rightPt+=.04;
 assert.deepEqual(proposePdfExplicitSpaces(corrupt,corrupt.evidence,stage.provenance,stage.children,[m]),[]);
});

test("exact reviewed spacing applies only to unchanged node typography, text and rich runs",()=>{
 const {source,stage,m}=fixture(),p=proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[m]);assert.equal(p.length,1);
 const result=applyPdfExplicitSpaces(stage.children,p);assert.deepEqual(result[0].richText,p[0].runs);assert.notDeepEqual(stage.children[0].richText,p[0].runs);
 const changed=structuredClone(stage.children);changed[0].typography!.size=11;
 assert.deepEqual(applyPdfExplicitSpaces(changed,p),changed);
 const edited=structuredClone(stage.children);edited[0].richText![0].text+=" edited";
 assert.deepEqual(applyPdfExplicitSpaces(edited,p),edited);
 assert.deepEqual(applyPdfExplicitSpaces(stage.children,[p[0],p[0]]),stage.children);
});
