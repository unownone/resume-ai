import test from "node:test";
import assert from "node:assert/strict";
import { provePdfSourcePanels,proposePdfRegionPanels,proposePdfPanelInsets } from "./pdf-region-panel-review.ts";
import {proposePdfEditableFlow} from "./pdf-region-review.ts";
import {stageImport} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
function source():PdfEvidence{
 const raw=[["h",38,40,340,55],["l1",43,100,140,110],["l2",43,140,130,150],["l3",43,180,145,190],
 ["r1",180,100,550,110],["r2",180,140,500,150],["r3",180,180,530,190]];
 const rows=raw.map(([sourceId,...b])=>({sourceId:String(sourceId),bbox:b.map(Number) as [number,number,number,number],measuredSizePt:10}));
 return {evidence:{format:"pdf",rows:rows.map(r=>({sourceId:r.sourceId,page:1,kind:"paragraph",runs:[{text:r.sourceId}]}))},
 pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows}],warnings:[],
 visualEvidence:{pages:[{page:1,complete:true,elements:[{kind:"filled-rect",bbox:[40,90,148,200],color:"#e7f0f5",paintIndex:5}]}],
 rows:Object.fromEntries(rows.map((r,i)=>[r.sourceId,[{text:r.sourceId,start:0,end:r.sourceId.length,bbox:r.bbox,paintIndex:i===0?2:10+i}]]))}};
}
test("one fully enclosed independently painted source region has bounded normal-flow panel evidence",()=>{
 const s=source(),p=provePdfSourcePanels(s);
 assert.equal(p.length,1);assert.equal(p[0].side,"left");assert.equal(p[0].color,"#e7f0f5");assert.deepEqual(p[0].horizontalPaddingPt,[3,3]);assert.deepEqual(p[0].inkInsetsPt,[10,3,10,3]);
 assert.equal(p[0].outerGutterPt,32);assert.deepEqual(p[0].sourceIds,["l1","l2","l3"]);
 const stage=stageImport(s.evidence),plan=proposePdfEditableFlow(s,s.evidence,stage.provenance,stage.children);
 assert(plan);assert.equal(proposePdfRegionPanels(s,s.evidence,stage.provenance,stage.children,plan).length,1);
 assert.equal(proposePdfRegionPanels(s,s.evidence,stage.provenance,stage.children,undefined).length,0);
});
test("opaque overprint, ambiguous stack, clipped proof, partial/cross-region containment and missing exact glyph index reject",()=>{
 for(const mutate of [(s:PdfEvidence)=>{s.visualEvidence!.rows.l1[0].paintIndex=4},(s:PdfEvidence)=>{delete s.visualEvidence!.rows.l2[0].paintIndex},
 (s:PdfEvidence)=>{s.visualEvidence!.pages[0].complete=false},(s:PdfEvidence)=>{s.visualEvidence!.pages[0].elements[0].bbox[2]=181},
 (s:PdfEvidence)=>{s.visualEvidence!.pages[0].elements[0].bbox[3]=180},(s:PdfEvidence)=>{s.visualEvidence!.pages[0].elements.push({kind:"filled-rect",bbox:[40,90,145,200],color:"#aa0000",paintIndex:6})}]){
  const s=source();mutate(s);assert.equal(provePdfSourcePanels(s).length,0);
 }
});

test("shared physical insets require repeated edges on every matching paper page",()=>{
 const s=source(),p=provePdfSourcePanels(s)[0];assert(p);
 // The panel fixture has only one independent full-width page and cannot
 // infer a shared multi-page margin.
 assert.equal(proposePdfPanelInsets(s,[p],"A4"),undefined);
 const a={...s.pages[0],widthPt:595.276,heightPt:841.89,rows:[{sourceId:"left1",bbox:[40,40,550,50] as [number,number,number,number]},{sourceId:"left2",bbox:[40,60,550,70] as [number,number,number,number]}]};
 s.pages=[a,{...a,page:2,rows:structuredClone(a.rows)}];
 const proof={...p,contentLeftPt:40,contentRightPt:550};
 assert(proposePdfPanelInsets(s,[proof],"A4"));
 assert.equal(proposePdfPanelInsets(s,[proof],"Letter"),undefined);
 s.pages[1].rows[0].bbox[0]=41;
 assert.equal(proposePdfPanelInsets(s,[proof],"A4"),undefined);
});
