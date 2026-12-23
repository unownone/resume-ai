import test from "node:test";
import assert from "node:assert/strict";
import { stageImport, type ImportEvidence } from "../server/import-evidence.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";
import { classifyPdfSourceRegions, proposePdfEditableFlow } from "./pdf-region-review.ts";
import { applyPdfGroup, proposePdfGroups } from "./pdf-group-review.ts";
function fixture(rightFirst=false):PdfEvidence{
 const left=[["l1",40,100,140,110],["l2",40,140,130,150],["l3",40,180,145,190]];
 const right=[["r1",170,100,550,110],["r2",170,140,500,150],["r3",170,180,530,190]];
 const raw=[["h",38,40,330,55],...(rightFirst?[...right,...left]:[...left,...right]),["p",40,40,550,50],["q",40,70,400,80]];
 return {evidence:{format:"pdf",rows:raw.map(([sourceId],i)=>({sourceId:String(sourceId),page:i<7?1:2,kind:"paragraph",runs:[{text:sourceId==="r2"?"• Native list text":String(sourceId)}]}))},
 pages:[1,2].map(page=>({page,widthPt:595,heightPt:842,rotation:0,rows:raw.slice(page===1?0:7,page===1?7:undefined).map(([sourceId,...box])=>({sourceId:String(sourceId),bbox:box.map(Number) as [number,number,number,number],measuredSizePt:10}))})),warnings:[]};
}
function plan(source:PdfEvidence,review:ImportEvidence=source.evidence){const s=stageImport(review);return proposePdfEditableFlow(source,review,s.provenance,s.children);}
test("source proof covers complete lead/left/right + single page, canonical even right-first",()=>{
 for(const rightFirst of [false,true]){
 const source=fixture(rightFirst),regions=classifyPdfSourceRegions(source);
 assert(regions);assert.equal(regions.length,2);
 const first=regions[0];assert(first.mode==="columns");assert.deepEqual(first.lead,["h"]);assert.deepEqual(first.left,["l1","l2","l3"]);assert.equal(first.readingOrder,rightFirst?"right-first":"left-first");assert.equal(first.gutterPt,25);
 const result=plan(source);assert(result);assert.equal(result[1].newPage,true);assert.equal(result[0].mode,"columns");
 }
});
test("literal bullet conversion retains complete root provenance without crossing region",()=>{
 const source=fixture(),proposal=proposePdfGroups(source,source.evidence).find(p=>p.sourceId==="r2");
 assert(proposal);assert(plan(source,applyPdfGroup(source,source.evidence,proposal)));
 const review:ImportEvidence=structuredClone(source.evidence);review.rows[0].kind="heading";
 assert.equal(plan(source,review),undefined); // resulting section spans columns/pages
});
test("reject interleaving, overlapping cells, changed text, stale provenance, omitted and forged rows",()=>{
 const source=fixture(),wrong=structuredClone(source);[wrong.pages[0].rows[3],wrong.pages[0].rows[4]]=[wrong.pages[0].rows[4],wrong.pages[0].rows[3]];
 [wrong.evidence.rows[3],wrong.evidence.rows[4]]=[wrong.evidence.rows[4],wrong.evidence.rows[3]];
 assert.equal(classifyPdfSourceRegions(wrong),undefined);
 const overlap=structuredClone(source);overlap.pages[0].rows[2].bbox[2]=180;assert.equal(classifyPdfSourceRegions(overlap),undefined);
 const changed:ImportEvidence=structuredClone(source.evidence);changed.rows[1].runs[0].text="different";assert.equal(plan(source,changed),undefined);
 const missing:ImportEvidence=structuredClone(source.evidence);missing.rows.splice(1,1);assert.equal(plan(source,missing),undefined);
 const stage=stageImport(source.evidence);stage.provenance[1].blockId="forged";assert.equal(proposePdfEditableFlow(source,source.evidence,stage.provenance,stage.children),undefined);
});

test("reviewed adjacent date requires exact reversible proof and same region",()=>{
 const source=fixture();
 source.evidence.rows.splice(8,0,{sourceId:"d",page:2,kind:"paragraph",runs:[{text:"2020–2024"}]});
 source.pages[1].rows[0].bbox=[40,40,235,50];
 source.pages[1].rows.splice(1,0,{sourceId:"d",bbox:[480,40,550,50],measuredSizePt:10});
 const review:ImportEvidence=structuredClone(source.evidence);review.rows[7].kind="role";
 const pair={roleSourceId:"p",dateSourceId:"d",page:2,text:"2020–2024"};
 review.rows[7].date={text:pair.text,basis:"separate-right-aligned-cell"};review.rows.splice(8,1);
 const stage=stageImport(review);
 assert(proposePdfEditableFlow(source,review,stage.provenance,stage.children,{dates:[pair]}));
 assert.equal(proposePdfEditableFlow(source,review,stage.provenance,stage.children),undefined);
 assert.equal(proposePdfEditableFlow(source,review,stage.provenance,stage.children,{dates:[{...pair,text:"2020–2023"}]}),undefined);
});

test("explicit reviewed larger region heading establishes new root before the next source page",async()=>{
 const {proposePdfRegionGroups,applyPdfRegionGroup}=await import("./pdf-region-review.ts");
 const source=fixture();
 source.evidence.rows[4].runs=[{text:"R group"}];source.evidence.rows[5].runs=[{text:"ordinary body"}];
 source.pages[0].rows[4].measuredSizePt=13;source.pages[0].rows[4].bbox=[170,100,270,113];
 source.evidence.rows[7].runs=[{text:"Experience continued"}];source.pages[1].rows[0].measuredSizePt=13;source.pages[1].rows[0].bbox=[40,40,190,53];
 source.evidence.rows.push({sourceId:"q2",page:2,kind:"paragraph",runs:[{text:"third body"}]});
 source.pages[1].rows.push({sourceId:"q2",bbox:[40,90,400,100],measuredSizePt:10});
 const review:ImportEvidence=structuredClone(source.evidence);review.rows[4].kind="role";
 assert.equal(plan(source,review),undefined);
 const proposal=proposePdfRegionGroups(source,review).find(p=>p.sourceId==="p");
 assert(proposal);assert.equal(proposal.kind,"experience-heading");
 const grouped=applyPdfRegionGroup(source,review,proposal);assert(plan(source,grouped));
 const changed=structuredClone(review);changed.rows[7].runs[0].text="not source";
 assert.throws(()=>applyPdfRegionGroup(source,changed,proposal),/changed/);
});

test("cached original bullet marker replay still rejects changed text in any reviewed marker row",()=>{
 const source=fixture();
 source.evidence.rows.find(r=>r.sourceId==="r3")!.runs=[{text:"• Another native bullet"}];
 let review:ImportEvidence=source.evidence;
 for(const id of ["r2","r3"]){const proposal=proposePdfGroups(source,review).find(p=>p.sourceId===id);assert(proposal);review=applyPdfGroup(source,review,proposal);}
 assert(plan(source,review));
 const changed=structuredClone(review);changed.rows.find(r=>r.sourceId==="r3")!.runs[0].text="Forged body";
 assert.equal(plan(source,changed),undefined);
});
