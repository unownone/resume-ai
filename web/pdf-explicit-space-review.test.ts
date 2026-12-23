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

test("canonical fractional physical size must exactly equal the independent source size",()=>{
 const {source,stage,m}=fixture(),size=9.9626,factor=size/10;
 const geo=source.pages[0].rows[0];
 geo.measuredSizePt=size;geo.bbox[2]=40+(geo.bbox[2]-40)*factor;
 for(const s of source.visualEvidence!.rows.r){
  s.sizePt=size;s.bbox[0]=40+(s.bbox[0]-40)*factor;s.bbox[2]=40+(s.bbox[2]-40)*factor;
 }
 stage.children[0].typography!.size=size;
 const metric={...m,sizePt:size,naturalSpacePt:m.naturalSpacePt*factor,naturalWidthPt:m.naturalWidthPt*factor};
 assert.equal(proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[metric]).length,1);
 assert.deepEqual(proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[{...metric,sizePt:9.96}]),[]);
 const changed=structuredClone(stage.children);changed[0].typography!.size=9.96;
 assert.deepEqual(proposePdfExplicitSpaces(source,source.evidence,stage.provenance,changed,[{...metric,sizePt:9.96}]),[]);
});

function wideFixture(labels=['Mail','Portfolio','label','Example','City'],gaps=[10,2.6,10,2.6]){
 const text=labels.join(' '),tokens=[...text.matchAll(/\S+/gu)],widths=labels.map(()=>10),paint=[1,2,2,3,3];let x=40;
 const words=tokens.map((t,i)=>{const start=t.index!,end=start+t[0].length,word={start,end,text:t[0],widthPt:widths[i],leftPt:x,rightPt:x+widths[i],faceName:'NotoSans-Regular',sizePt:10,paintIndex:paint[i]};x=word.rightPt+(gaps[i]??0);return word});
 const row={sourceId:'contact',page:1,kind:'paragraph' as const,runs:[{text:labels[0],link:{href:'mailto:example@example.test',evidence:'exact-annotation-span' as const}},{text:' '},{text:labels.slice(1,3).join(' '),link:{href:'https://example.test/portfolio',evidence:'exact-annotation-span' as const}},{text:' '+labels.slice(3).join(' ')}],observedFont:'NotoSans-Regular'};
 const spans=[[0,0],[1,2],[3,4]].map(([a,b])=>({text:text.slice(words[a].start,words[b].end),start:words[a].start,end:words[b].end,bbox:[words[a].leftPt,90,words[b].rightPt,100] as [number,number,number,number],sizePt:10,faceName:'NotoSans-Regular',paintIndex:paint[a],...(a!==b?{wordAdvances:[{offset:words[a].end,em:gaps[a]/10}]}:{})}));
 const source:PdfFontEvidence={evidence:{format:'pdf',rows:[row]},pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:[{sourceId:'contact',bbox:[40,90,words.at(-1)!.rightPt,100],measuredSizePt:10}]}],warnings:[],visualEvidence:{pages:[],rows:{contact:spans},lexicalWords:{contact:words}}};
 const stage=stageImport(source.evidence),node=stage.children[0];node.typography={...face,size:10};
 const m={sourceId:'contact',blockId:node.id,text,face,sizePt:10,naturalSpacePt:2.6,naturalWidthPt:50+4*2.6,words:words.map(w=>({start:w.start,end:w.end,text:w.text,widthPt:10,face,sizePt:10}))};
 return {source,stage,m};
}
test('repeat independently observed wide operator separators retain unlinked blanks and complete exact annotated words',()=>{
 const {source,stage,m}=wideFixture(),proof=provePdfSourceSpaces(source,'contact');assert(proof);
 assert.deepEqual(proof.wideSeparators,[4,20]);assert.deepEqual(proof.spaces.map(s=>s.spacePt),[10,2.6,10,2.6]);
 const result=proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[m]);assert.equal(result.length,1);
 assert.equal(result[0].wordEvidence?.basis,'complete-word-advances');assert.deepEqual(result[0].runs.filter(r=>r.spacePt!==undefined),[{text:' ',spacePt:10},{text:' ',spacePt:10}]);
 assert.equal(result[0].runs.map(r=>r.text).join(''),m.text);assert.deepEqual(validateRichText(result[0].runs,m.text),result[0].runs);
 assert.deepEqual(result[0].runs.filter(r=>r.href),stage.children[0].richText?.filter(r=>r.href));
 assert.deepEqual(proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[{...m,words:undefined}]),[]);
 const wrong=structuredClone(m);wrong.words[1].widthPt+=.11;
 assert.deepEqual(proposePdfExplicitSpaces(source,source.evidence,stage.provenance,stage.children,[wrong]),[]);
 const changed=structuredClone(source.evidence);changed.rows[0].runs[3].text+=' changed';
 assert.deepEqual(proposePdfExplicitSpaces(source,changed,stage.provenance,stage.children,[m]),[]);
});
test('wide separators fail closed for lone, unequal, glyph-wide, linked or unsafe/mixed separator evidence',()=>{
 for(const x of [wideFixture(undefined,[10,2.6,2.6,2.6]),wideFixture(undefined,[10,2.6,10.1,2.6]),wideFixture(undefined,[10,10,10,2.6]),wideFixture(['Mail','Portfolio','|','Example','City'])])assert.equal(provePdfSourceSpaces(x.source,'contact'),undefined);
 const linked=wideFixture(),r=linked.source.evidence.rows[0];r.runs[1].link=r.runs[0].link;assert.equal(provePdfSourceSpaces(linked.source,'contact'),undefined);
 const same=wideFixture(),s=same.source.evidence.rows[0];s.runs[2].link=s.runs[0].link;assert.equal(provePdfSourceSpaces(same.source,'contact'),undefined);
 const unsafe=wideFixture();unsafe.source.evidence.rows[0].runs[0].link!.href='javascript:alert(1)';assert.equal(provePdfSourceSpaces(unsafe.source,'contact'),undefined);
 const rotated=wideFixture();rotated.source.visualEvidence!.rows.contact[2].bbox[3]+=.3;assert.equal(provePdfSourceSpaces(rotated.source,'contact'),undefined);
 const faceMismatch=wideFixture();faceMismatch.source.visualEvidence!.rows.contact[2].faceName='NotoSans-Bold';assert.equal(provePdfSourceSpaces(faceMismatch.source,'contact'),undefined);
});

test("actual multi-run line count, not a single-node ink witness, validates explicit spaces",async()=>{
 const {validateMeasuredPdfExplicitSpaces}=await import("./pdf-explicit-space-review.ts");
 const p=[{blockId:"link"}] as Parameters<typeof validateMeasuredPdfExplicitSpaces>[0];
 const before=[{id:"link",lineCount:2,segment:0,region:"main"},{id:"other",lineCount:1,segment:0,region:"main"}];
 const after=[{...before[0],lineCount:1},{...before[1]}]; // multi-run, no singleLine ink witness
 assert(validateMeasuredPdfExplicitSpaces(p,before,after));
 assert(!validateMeasuredPdfExplicitSpaces(p,before,before));
 assert(!validateMeasuredPdfExplicitSpaces(p,before,[after[0],{...after[1],lineCount:2}]));
 assert(!validateMeasuredPdfExplicitSpaces(p,before,[{...after[0],region:"left"},after[1]]));
 assert(!validateMeasuredPdfExplicitSpaces(p,before,[{...after[0],lineCount:undefined},after[1]]));
});
