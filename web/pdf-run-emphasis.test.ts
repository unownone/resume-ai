import {applyExplicitHistoricalMixedRows} from "./pdf-mixed-historical-review.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import {applyPdfRunEmphasis,proposePdfRunEmphasis} from "./pdf-run-emphasis.ts";
const row={sourceId:"r",page:1,kind:"paragraph" as const,runs:[{text:"A "},{text:"linked",link:{href:"https://example.test",evidence:"exact-annotation-span" as const}},{text:" word"}]};
const box:[number,number,number,number]=[10,10,90,20];
const source:PdfEvidence={evidence:{format:"pdf",rows:[row]},pages:[{page:1,widthPt:612,heightPt:792,rotation:0,rows:[{sourceId:"r",bbox:box,measuredSizePt:10}]}],warnings:[],visualEvidence:{
 pages:[{page:1,elements:[],complete:true}],
 rows:{r:[{text:"A ",bbox:box,start:0,end:2,faceName:"Noto Sans Regular"},{text:"linked",bbox:box,start:2,end:8,faceName:"NotoSans-Bold"},{text:" word",bbox:box,start:8,end:13,faceName:"NotoSans-Italic"}]}
}};
const node:ResumeNode={id:"block",type:"paragraph",text:"A linked word",richText:[{text:"A "},{text:"linked",href:"https://example.test"},{text:" word"}]};
const p=[{sourceId:"r",page:1,blockId:"block"}];
test("mixed source marks preserve exact run boundaries, URL and text",()=>{
 const proposals=proposePdfRunEmphasis(source,source.evidence,p,[node]);
 assert.deepEqual(proposals,[{sourceId:"r",page:1,blockId:"block",font:"Noto Sans",marks:[{index:1,bold:true},{index:2,italic:true}]}]);
 const updated=applyPdfRunEmphasis([node],proposals)[0];
 assert.equal(updated.typography?.font,"Noto Sans");assert.equal(updated.typography?.weight,400);
 assert.equal(updated.text,node.text);assert.equal(updated.richText?.[1].href,node.richText?.[1].href);assert.equal(updated.richText?.length,3);
 assert.deepEqual(updated.richText,[{text:"A "},{text:"linked",href:"https://example.test",bold:true},{text:" word",italic:true}]);
 assert.equal(node.richText?.[1].bold,undefined);
});
test("no marks from missing, unsupported, mixed-family or partial span evidence",()=>{
 for(const variant of [
 {text:"linke",end:7,faceName:"NotoSans-Bold"},
 {text:"linked",end:8,faceName:"NotoSans-ExtraBold"},
 {text:"linked",end:8,faceName:"Inter-Bold"},
 {text:"linked",end:8,faceName:"UnknownFont"}
 ]){
   const clone=structuredClone(source);Object.assign(clone.visualEvidence!.rows.r[1],variant);
   assert.deepEqual(proposePdfRunEmphasis(clone,clone.evidence,p,[node]),[]);
 }
 assert.deepEqual(proposePdfRunEmphasis(source,{format:"pdf",rows:[{...row,runs:[{text:"Changed"}]}]},p,[node]),[]);
});

test("explicit historical mixed-face transport preserves independent marks, links and text; no implicit alias or stale evidence",()=>{
 const proposals=proposePdfRunEmphasis(source,source.evidence,p,[node]),styled=applyPdfRunEmphasis([node],proposals);
 const apply=(alias:string|undefined,accepted=proposals,actual=styled)=>applyExplicitHistoricalMixedRows(source,source.evidence,p,[node],actual,accepted,[],alias);
 assert.equal(apply(undefined)[0].typography?.font,"Noto Sans");
 assert.equal(apply("Noto Sans (2.004)",[])[0].typography?.font,"Noto Sans");
 const selected=apply("Noto Sans (2.004)")[0];assert.equal(selected.typography?.font,"Noto Sans (2.004)");
 assert.deepEqual(selected.richText,styled[0].richText);assert.equal(selected.text,node.text);
 const changed=structuredClone(styled);changed[0].richText![1].href="https://other.test";
 assert.equal(apply("Noto Sans (2.004)",proposals,changed)[0].typography?.font,"Noto Sans");
 const wrongMark=structuredClone(styled);wrongMark[0].richText![1].bold=false;
 assert.equal(apply("Noto Sans (2.004)",proposals,wrongMark)[0].typography?.font,"Noto Sans");
 assert.equal(apply("unknown")[0].typography?.font,"Noto Sans");
});
