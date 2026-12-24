import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import {proposeTexTypography,applyTexTypography,type TexTypographySource} from "./tex-typography-review.ts";
import {proposeTexEditableFlow} from "./tex-flow-review.ts";
import {proposeTexColumnEntrance,type TexMeasuredInput} from "./tex-measured-spacing.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
async function fixture(){
 const bytes=new Uint8Array(readFileSync(new URL("../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/resume.tex",import.meta.url)));
 const source=await prepareTexImport({name:"resume.tex",size:bytes.length,arrayBuffer:async()=>bytes.buffer});
 assert(source.evidence&&source.sourceTypography&&source.sourceFlow?.columnEntrance);
 const proof=source.sourceFlow.columnEntrance,review=source.evidence,stage=stageImport(review),src:TexTypographySource={...source,evidence:review,sourceTypography:source.sourceTypography};
 const design={paper:"A4" as const,marginTop:14,marginBottom:16,marginLeft:15,marginRight:15};
 const plan=proposeTexEditableFlow(src,review,stage.provenance,stage.children,design);assert(plan);
 const typography=proposeTexTypography(src,review,stage.provenance,stage.children,"A4"),children=applyTexTypography(stage.children,typography);
 const input:TexMeasuredInput={source:src,review,refs:stage.provenance,proofChildren:stage.children,children,typography,design:{...design,flowPlan:plan}};
 const face=(id:string)=>({font:src.sourceTypography[id].font!,weight:src.sourceTypography[id].weight!,italic:!!src.sourceTypography[id].italic});
 const id=(sid:string)=>stage.provenance.find(p=>p.sourceId===sid)!.blockId;
 const size=(sid:string)=>src.sourceTypography[sid].size!;
 const metrics:RegionParagraphMetric[]=[
  {id:id(proof.leadId),top:70,height:12,baseline:80,lastBaseline:80,lineCount:1,marginBefore:0,segment:0,region:"lead",lines:1,lineHeight:12,size:size(proof.leadId),left:40,texRegionLeadInk:{text:review.rows.find(r=>r.sourceId===proof.leadId)!.runs.map(r=>r.text).join(""),face:face(proof.leadId),sizePt:size(proof.leadId),descentPt:2}},
  {id:id(proof.leftId),top:115,height:14,baseline:124,lastBaseline:124,lineCount:1,marginBefore:20,segment:0,region:"left",lines:1,lineHeight:14,size:size(proof.leftId),left:43,singleLine:true,sizePt:size(proof.leftId),inkAscentPt:9,inkFace:face(proof.leftId),panelTop:90,panelBottom:460},
  {id:id(proof.rightId),top:111,height:14,baseline:120,lastBaseline:120,lineCount:1,marginBefore:20,segment:0,region:"right",lines:1,lineHeight:14,size:size(proof.rightId),left:200,singleLine:true,sizePt:size(proof.rightId),inkAscentPt:9,inkFace:face(proof.rightId)},
 ];
 return {input,metrics,plan};
}
test("authored top-aligned entrance uses final lead baseline, physical skip and loaded glyph extents",async()=>{
 const {input,metrics,plan}=await fixture();
 const got=proposeTexColumnEntrance(input,metrics,plan);
 assert(got);
 const left=got.plan[0];assert(left.mode==="columns");assert.equal(left.leftPanel?.startPt,5.94);
 assert.equal(got.gaps[0].spaceBefore,7.951);
 assert.equal(got.gaps[1].spaceBefore,12.91);
 assert(Math.abs(got.anchors[0].expectedPanelTop!-95.9402)<.001);
 assert(Math.abs(got.anchors[0].expectedBaseline-117.8916)<.001);
 assert(Math.abs(got.anchors[1].expectedBaseline-112.9103)<.001);
});
test("source changes, unavailable ink, wrapped lead and unsafe negative panel offset invalidate the proposal",async()=>{
 const {input,metrics,plan}=await fixture();
 for(const altered of [metrics.map((m,i)=>i===0?{...m,texRegionLeadInk:undefined}:m),metrics.map((m,i)=>i===0?{...m,lines:2}:m),
   metrics.map((m,i)=>i===0?{...m,texRegionLeadInk:{...m.texRegionLeadInk!,descentPt:11}}:m),
   metrics.map((m,i)=>i===1?{...m,panelTop:100}:m),
   metrics.map((m,i)=>i===2?{...m,inkFace:{font:"Inter",weight:700,italic:false}}:m)]){
  assert.equal(proposeTexColumnEntrance(input,altered,plan),undefined);
 }
 const stale=structuredClone(input);stale.review=structuredClone(stale.review);stale.review.rows[0].runs[0].text="edited";
 assert.equal(proposeTexColumnEntrance(stale,metrics,plan),undefined);
});
