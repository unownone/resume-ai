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

import {proposePdfRoleDates} from "./pdf-role-date-review.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
test("dense hypothetical role proposals equal full-review proof across edits, reorderings and existing roles",()=>{
 const evidence:PdfEvidence={evidence:{format:"pdf",rows:[]},pages:[],warnings:[]};
 for(let page=1;page<=3;page++){
  const geometry:PdfEvidence["pages"][number]={page,widthPt:595,heightPt:842,rotation:0,rows:[]};evidence.pages.push(geometry);
  for(let i=0;i<12;i++){
   const y=30+i*62,role="role-"+page+"-"+i,date="date-"+page+"-"+i,body="body-"+page+"-"+i;
   evidence.evidence.rows.push({sourceId:role,page,kind:"paragraph",runs:[{text:"Fictional Engineer "+i}]},{sourceId:date,page,kind:"paragraph",runs:[{text:"2022–2025"}]},{sourceId:body,page,kind:"paragraph",runs:[{text:i%2?"• Delivered systems":"Ordinary prose."}]});
   geometry.rows.push({sourceId:role,bbox:[36,y,220,y+10],measuredSizePt:10},{sourceId:date,bbox:[430,y,550,y+10],measuredSizePt:10},{sourceId:body,bbox:[36,y+20,310,y+30],measuredSizePt:10});
  }
 }
 const variants:ImportEvidence[]=[structuredClone(evidence.evidence),structuredClone(evidence.evidence),structuredClone(evidence.evidence)];
 variants[1].rows[3].kind="role";variants[1].rows[9].runs[0].text="Edited role";variants[1].rows[16].runs[0].text="Malformed date";
 [variants[2].rows[4],variants[2].rows[5]]=[variants[2].rows[5],variants[2].rows[4]];
 for(const review of variants){
  const actual=proposePdfGroups(evidence,review),nonRoles=new Set(actual.filter(p=>p.kind!=="role").map(p=>p.sourceId));
  const expected=review.rows.flatMap((row,index)=>{
   const original=evidence.evidence.rows.find(r=>r.sourceId===row.sourceId);
   if(row.kind!=="paragraph"||!row.page||nonRoles.has(row.sourceId)||!original||original.kind!==row.kind||original.page!==row.page||JSON.stringify(original.runs)!==JSON.stringify(row.runs)||row.date!==undefined)return [];
   const full={...review,rows:review.rows.map((r,i)=>i===index?{...r,kind:"role" as const}:r)};
   return proposePdfRoleDates(evidence,full).some(p=>p.roleSourceId===row.sourceId)?[row.sourceId]:[];
  });
  assert.deepEqual(actual.filter(p=>p.kind==="role").map(p=>p.sourceId),expected);
 }
});

test("page-1 regular subtitle below header and above contact line is not proposed as a heading", async () => {
  const { proposeRichPdfGroups } = await import("./pdf-group-review.ts");
  const subRows = [
    { sourceId: "s0", page: 1, kind: "paragraph" as const, observedFont: "Inter-Bold", runs: [{ text: "MIRA EXAMPLE" }] },
    { sourceId: "s1", page: 1, kind: "paragraph" as const, observedFont: "Inter-Regular", runs: [{ text: "Platform Engineer" }] },
    { sourceId: "s2", page: 1, kind: "paragraph" as const, observedFont: "Inter-Regular", runs: [{ text: "mira@example.test", link: { href: "mailto:mira@example.test", evidence: "exact-annotation-span" as const } }] },
    { sourceId: "s3", page: 1, kind: "paragraph" as const, observedFont: "Inter-Bold", runs: [{ text: "Summary" }] },
    { sourceId: "s4", page: 1, kind: "paragraph" as const, observedFont: "Inter-Regular", runs: [{ text: "Backend-focused engineer delivering dependable services." }] },
    { sourceId: "s5", page: 1, kind: "paragraph" as const, observedFont: "Inter-Bold", runs: [{ text: "Experience" }] },
    { sourceId: "s6", page: 1, kind: "paragraph" as const, observedFont: "Inter-Regular", runs: [{ text: "• Built dependable multitenant ingestion pipelines." }] },
    { sourceId: "s7", page: 1, kind: "paragraph" as const, observedFont: "Inter-Regular", runs: [{ text: "• Reduced duplicate downstream writes by 35% in load tests." }] },
    { sourceId: "s8", page: 1, kind: "paragraph" as const, observedFont: "Inter-Regular", runs: [{ text: "• Documented failure modes and rollback paths." }] },
  ];
  const subSource: PdfEvidence = {
    evidence: { format: "pdf", rows: subRows },
    pages: [{
      page: 1, widthPt: 612, heightPt: 792, rotation: 0,
      rows: [
        { sourceId: "s0", bbox: [45, 36, 220, 60], measuredSizePt: 24.8 },
        { sourceId: "s1", bbox: [45, 64, 160, 76], measuredSizePt: 12 },
        { sourceId: "s2", bbox: [45, 80, 180, 90], measuredSizePt: 10 },
        { sourceId: "s3", bbox: [45, 102, 110, 114], measuredSizePt: 12 },
        { sourceId: "s4", bbox: [45, 124, 420, 134], measuredSizePt: 10 },
        { sourceId: "s5", bbox: [45, 148, 125, 160], measuredSizePt: 12 },
        { sourceId: "s6", bbox: [45, 170, 380, 180], measuredSizePt: 10 },
        { sourceId: "s7", bbox: [45, 190, 380, 200], measuredSizePt: 10 },
        { sourceId: "s8", bbox: [45, 210, 380, 220], measuredSizePt: 10 },
      ],
    }],
    warnings: [],
  };
  for (const proposals of [proposePdfGroups(subSource, subSource.evidence), proposeRichPdfGroups(subSource, subSource.evidence)]) {
    assert.equal(proposals.some(p => p.sourceId === "s1" && p.kind === "heading"), false);
    assert.equal(proposals.find(p => p.sourceId === "s0")?.kind, "header");
    assert.equal(proposals.find(p => p.sourceId === "s3")?.kind, "heading");
    assert.equal(proposals.find(p => p.sourceId === "s5")?.kind, "experience-heading");
  }
});

