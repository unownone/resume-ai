import test from "node:test";
import assert from "node:assert/strict";
import {proposePdfGroups,applyPdfGroup} from "./pdf-group-review.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
const texts=["Example Name","Experience","Fictional Employer","Engineer","2022–2025","• Delivered systems"];
const rows=texts.map((text,index)=>({sourceId:"r"+index,page:1,kind:"paragraph" as const,runs:[{text}]}));
const source:PdfEvidence={evidence:{format:"pdf",rows},pages:[{page:1,widthPt:595.276,heightPt:841.89,rotation:0,rows:[
 {sourceId:"r0",bbox:[36,20,210,40],measuredSizePt:20},
 {sourceId:"r1",bbox:[36,55,110,67],measuredSizePt:12},
 {sourceId:"r2",bbox:[36,80,170,90],measuredSizePt:10},
 {sourceId:"r3",bbox:[36,100,160,110],measuredSizePt:10},
 {sourceId:"r4",bbox:[420,100,540,110],measuredSizePt:10},
 {sourceId:"r5",bbox:[36,125,220,135],measuredSizePt:10},
]}],warnings:[]};
test("PDF grouping only proposes visible clues and never changes original rows",()=>{
 const proposals=proposePdfGroups(source,source.evidence);
 assert.deepEqual(proposals.map(({kind})=>kind).sort(),["bullet","experience-heading","header","role"]);
 const bullet=proposals.find(p=>p.kind==="bullet")!;
 const classified=applyPdfGroup(source,source.evidence,bullet);
 assert.equal(classified.rows[5].kind,"bullet");
 assert.equal(classified.rows[5].runs[0].text,"Delivered systems");
 assert.equal(source.evidence.rows[5].runs[0].text,"• Delivered systems");
 assert.throws(()=>applyPdfGroup(source,classified,bullet),/changed/);
});
test("column uncertainty disables speculative header and headings",()=>{
 const uncertain={...source,warnings:[{page:1,code:"multi_column_reading_order_requires_review"}]};
 assert.equal(proposePdfGroups(uncertain,source.evidence).some(p=>p.kind==="header"||p.kind==="experience-heading"),false);
});
