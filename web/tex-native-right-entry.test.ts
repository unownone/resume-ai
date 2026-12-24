import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import {proposeTexTypography,applyTexTypography} from "./tex-typography-review.ts";
import {applyExplicitTexHistoricalVersion} from "./historical-font-review.ts";
import {proposeTexEditableFlow} from "./tex-flow-review.ts";
import {proposeTexInlineHeadings,applyTexInlineHeadings} from "./tex-inline-heading-review.ts";
import {proposeNativeAuthoredRegions,type TexMeasuredInput} from "./tex-measured-spacing.ts";
import {applicableNativeAuthoredRegions,validateNativeAuthoredRegions} from "../packages/domain/flow-layout.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
import type {ResumeNode} from "../packages/domain/types.ts";
const alias="Noto Sans (2.004)";
async function fixture(){
 const b=readFileSync(new URL("../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/resume.tex",import.meta.url));
 const source=await prepareTexImport({name:"resume.tex",size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});
 assert(source.evidence&&source.sourceTypography);
 const typed={...source,evidence:source.evidence,sourceTypography:source.sourceTypography},stage=stageImport(typed.evidence);
 const typography=applyExplicitTexHistoricalVersion(proposeTexTypography(typed,typed.evidence,stage.provenance,stage.children,typed.declaredPaper),alias);
 const base={...typography.design,...typography.margins,paper:typed.declaredPaper};
 const flowPlan=proposeTexEditableFlow(typed,typed.evidence,stage.provenance,stage.children,base);assert(flowPlan);
 const design={...base,flowPlan,typography:{date:{font:alias,size:9.9626,italic:true,color:"#000000"}}},styled=applyTexTypography(stage.children,typography,true);
 const inline=proposeTexInlineHeadings(typed,typed.evidence,stage.provenance,stage.children,styled,design,alias);assert.equal(inline.length,1);
 const children=applyTexInlineHeadings(styled,inline,design);
 const flat=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>[n,...flat(n.children??[])]);
 const heading=flat(children).find(n=>n.text==="Profile")!,body=flat(children).find(n=>n.id===inline[0].previousBlockId)!,terminal=flat(children).find(n=>n.id===inline[0].blockId)!;
 heading.dividerAfter={color:"#175b83",widthPt:.5479,gapPt:6.567};terminal.dividerAfter={color:"#175b83",widthPt:.5479,gapPt:11.443};
 body.typography={...body.typography,spaceBefore:3.97};terminal.typography={...terminal.typography,lineHeight:1};
 const hFace={font:alias,weight:700,italic:false},bFace={font:alias,weight:400,italic:false};
 // Synthetic geometry for proof-unit coverage only; real browser capture must
 // independently measure loaded face ranges, not replay these fixture values.
 const hBase=118.359,bBase=hBase+22.9142,pitch=11.9552,baselines=[bBase,bBase+pitch,bBase+2*pitch,bBase+3*pitch],last=baselines.at(-1)!;
 const words=body.text.match(/\S+/gu)??[];const lines=[words.slice(0,10),words.slice(10,20),words.slice(20,29),words.slice(29)].map(a=>a.join(""));
 const metric=(n:ResumeNode,x:Partial<RegionParagraphMetric>):RegionParagraphMetric=>({id:n.id,segment:0,region:"right",lines:1,left:200.69,size:n.typography!.size!,lineHeight:12,top:0,height:0,marginBefore:0,baseline:0,...x});
 const hm=metric(heading,{top:107,height:20,marginBefore:18.71,baseline:hBase,lastBaseline:hBase,lineCount:1,singleLine:true,inkAscentPt:9.18,inkDescentPt:.12,sizePt:11.9552,inkFace:hFace});
 const bm=metric(body,{top:130.97,height:60,marginBefore:3.97,baseline:bBase,lastBaseline:last,lineCount:4,lines:4,size:9.9626,lineHeight:pitch,
    inlineBodyInk:{text:body.text,face:bFace,sizePt:9.9626,baselines,lineMembership:lines,ascentPt:7.65,descentPt:2.4}});
 const nm=metric(terminal,{inlineHeadingOf:body.id,top:last-9.18,height:bm.top+bm.height-(last-9.18),baseline:last,lastBaseline:last,lineCount:1,singleLine:true,inkFace:hFace,inkAscentPt:9.18,inkDescentPt:.12,sizePt:11.9552});
 const role=flat(children).find(n=>n.id==="import-row-28")!;assert(role?.dates);
 role.typography={...role.typography,spaceBefore:2.47};
 const rm=metric(role,{top:nm.top+nm.height+2.47,height:14,marginBefore:2.47,baseline:last+27.8955,lastBaseline:last+27.8955,dateBaselinePt:last+27.8955,
    lineCount:1,singleLine:true,nativeAuthoredInk:[{part:"body",text:role.text,face:hFace,sizePt:9.9626,ascentPt:7.6,descentPt:2.4},
    {part:"date",text:role.dates,face:{font:alias,weight:400,italic:true},sizePt:9.9626,ascentPt:7.6,descentPt:0.1}]});
 const i:TexMeasuredInput={source:typed,review:typed.evidence,refs:stage.provenance,proofChildren:stage.children,children,typography,design,approvedHistoricalAlias:alias};
 return {i,metrics:[hm,bm,nm,rm],heading,body,terminal,role};
}
test("literal right section exit requires exact source pitch, actual separate inline body and heading ink",async()=>{
 const f=await fixture(),token=proposeNativeAuthoredRegions(f.i,f.metrics);assert(token);assert.equal(token.groups.length,0);assert.equal(token.rightEntries?.length,1);
 assert.equal(token.rightEntries![0].sourcePitchPt,22.9142);
 assert.equal(token.rightEntries![0].exit?.roleId,f.role.id);assert.equal(token.rightEntries![0].exit?.sourcePitchPt,27.8955);
 // Real mixed final-line expansion is permitted only at the shared
 // inline heading baseline and only by its actual measured ink ascent.
 const expanded=structuredClone(f.metrics),ink=expanded[1].inlineBodyInk!,delta=expanded[2].inkAscentPt!-ink.ascentPt;
 ink.baselines[ink.baselines.length-1]+=delta;expanded[1].lastBaseline!+=delta;expanded[1].height+=delta;
 expanded[2].baseline+=delta;expanded[2].lastBaseline!+=delta;expanded[2].top+=delta;
 expanded[3].baseline+=delta;expanded[3].lastBaseline!+=delta;expanded[3].dateBaselinePt!+=delta;expanded[3].top+=delta;
 assert.equal(proposeNativeAuthoredRegions(f.i,expanded)?.rightEntries?.[0].exit?.roleId,f.role.id);
 const tooLarge=structuredClone(expanded);tooLarge[2].inkAscentPt!-=.5;
 assert.equal(proposeNativeAuthoredRegions(f.i,tooLarge)?.rightEntries?.[0].exit,undefined);
 const badEarlier=structuredClone(expanded);badEarlier[1].inlineBodyInk!.baselines[1]+=.5;
 assert.equal(proposeNativeAuthoredRegions(f.i,badEarlier)?.rightEntries?.[0].exit,undefined);
 const badCommon=structuredClone(expanded);badCommon[1].inlineBodyInk!.baselines[3]+=.25;
 assert.equal(proposeNativeAuthoredRegions(f.i,badCommon)?.rightEntries?.[0].exit,undefined);
 const wrongRole=structuredClone(f.metrics);wrongRole[3].dateBaselinePt!+=2;
 assert.equal(proposeNativeAuthoredRegions(f.i,wrongRole)?.rightEntries?.[0].exit,undefined);
 const missingRoleInk=structuredClone(f.metrics);delete missingRoleInk[3].nativeAuthoredInk;
 assert.equal(proposeNativeAuthoredRegions(f.i,missingRoleInk)?.rightEntries?.[0].exit,undefined);
 const shiftedRole=structuredClone(f.metrics);shiftedRole[3].baseline+=2;
 assert.equal(proposeNativeAuthoredRegions(f.i,shiftedRole)?.rightEntries?.[0].exit,undefined);
 const altered=structuredClone(token);altered.rightEntries![0].exit!.roleSha256="a".repeat(64);
 assert(!applicableNativeAuthoredRegions({children:f.i.children,design:{...f.i.design,nativeAuthoredRegions:altered}}));
 assert(applicableNativeAuthoredRegions({children:f.i.children,design:{...f.i.design,nativeAuthoredRegions:token}}));
 assert.equal(proposeNativeAuthoredRegions({...f.i,approvedHistoricalAlias:undefined},f.metrics),undefined);
 const bad=structuredClone(f.metrics);bad[1].baseline+=2;assert.equal(proposeNativeAuthoredRegions(f.i,bad),undefined);
 const noInk=structuredClone(f.metrics);delete noInk[1].inlineBodyInk;assert.equal(proposeNativeAuthoredRegions(f.i,noInk),undefined);
 const wrong=structuredClone(f.metrics);wrong[2].inkFace!.font="Inter";assert.equal(proposeNativeAuthoredRegions(f.i,wrong),undefined);
 const stale=structuredClone(token);stale.rightEntries![0].bodySha256="a".repeat(64);assert(!applicableNativeAuthoredRegions({children:f.i.children,design:{...f.i.design,nativeAuthoredRegions:stale}}));
 assert(!validateNativeAuthoredRegions({...token,rightEntries:[]}));
});

test("approved literal right entry changes only editable positive Word before spacing; exact historical fonts required",async()=>{
 const {i,metrics}=await fixture(),token=proposeNativeAuthoredRegions(i,metrics);assert(token);
 const {prepareWordHistoricalEmbedding,encodeResumeDocx}=await import("../packages/word/export.ts");
 const {unzipSync}=await import("fflate");
 const {selectResumeExport}=await import("../packages/domain/export-selection.ts");
 const draft={children:structuredClone([...i.children]),design:{...i.design,nativeAuthoredRegions:token}};
 const fetcher=async(path:string)=>new Response(readFileSync(new URL("../public"+path,import.meta.url)));
 const opt=await prepareWordHistoricalEmbedding(draft,fetcher),out=encodeResumeDocx(draft,opt);
 const xml=new TextDecoder().decode(unzipSync(out.bytes)["word/document.xml"]);
 assert(out.warnings.some(w=>w.includes("Reviewed literal right-column section entry uses bounded positive")));
 assert.match(xml,/w:before="60" w:after="0" w:line="211" w:lineRule="auto"/);
 assert(out.warnings.some(w=>w.includes("Reviewed literal right-column mixed heading preserves")));
 const role=xml.match(/<w:p>.*?<\/w:p>/g)?.find(p=>p.includes("Juniper Example Partners"));assert(role);
 assert.match(role,/w:before="(?:[1-9]|1[0-9]|2[0-9])" w:after="0"/);
 const unsafeExit=structuredClone(draft);unsafeExit.design.nativeAuthoredRegions.rightEntries![0].exit!.sourcePitchPt=6;
 assert(!encodeResumeDocx(unsafeExit,opt).warnings.some(w=>w.includes("Reviewed literal right-column mixed heading preserves")));
 assert(!encodeResumeDocx(draft).warnings.some(w=>w.includes("Reviewed literal right-column section entry")));
 const unsafe=structuredClone(draft);unsafe.design.nativeAuthoredRegions.rightEntries![0].sourcePitchPt=6;
 assert(!encodeResumeDocx(unsafe,opt).warnings.some(w=>w.includes("Reviewed literal right-column section entry")));
});

test("complete shaded source panel uses only independently authored contiguous intervals; actual panel evidence and source anchor required",async()=>{
 const f=await fixture(),plan=f.i.design.flowPlan![0];assert(plan.mode==="columns"&&plan.leftPanel);
 plan.leftPanel={...plan.leftPanel,startPt:12.987};
 const roots=plan.left.map(id=>f.i.children.find(n=>n.id===id)!);
 const flatten=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>[n,...flatten(n.children??[])]);
 const nodes=flatten(roots),metrics:RegionParagraphMetric[]=[];
 for(const n of nodes){
  const ref=f.i.refs.find(r=>r.blockId===n.id)!,source=f.i.source.sourceTypography[ref.sourceId],t=n.typography!,prior=metrics.at(-1),lineCount=n.text.startsWith("Fictional Financial Analysis")?2:1,
    baseline=prior?prior.lastBaseline!+source.baselinePitch!.distancePt:123.28,lineHeight=t.size!*(t.lineHeight??1.18),top=baseline-7,
    lastBaseline=baseline+(lineCount-1)*lineHeight,height=lineCount*lineHeight;
  if(source.divider)n.dividerAfter={color:source.divider.color,widthPt:source.divider.widthPt,gapPt:6.567};
  const face={font:t.font!,weight:t.weight!,italic:false};
  metrics.push({id:n.id,segment:0,region:"left",lines:lineCount,lineCount,singleLine:lineCount===1,size:t.size!,sizePt:t.size!,lineHeight,
    left:45.51,top,baseline,lastBaseline,height,marginBefore:prior?top-prior.top-prior.height:0,panelTop:110,panelBottom:480,
    nativeAuthoredInk:[{part:"body",text:n.text,face,sizePt:t.size!,ascentPt:7,descentPt:2}]});
 }
 const token=proposeNativeAuthoredRegions(f.i,metrics);assert(token);
 const group=token.groups.find(g=>g.region==="left");assert(group);assert.equal(group.rows.length,nodes.length-1);
 assert(applicableNativeAuthoredRegions({children:f.i.children,design:{...f.i.design,nativeAuthoredRegions:token}}));
 const missing=structuredClone(metrics);delete missing[1].panelTop;assert.equal(proposeNativeAuthoredRegions(f.i,missing),undefined);
 const wrong=structuredClone(metrics);wrong[2].left+=1;assert.equal(proposeNativeAuthoredRegions(f.i,wrong),undefined);
 const drop=structuredClone(token);drop.groups[0].rows.pop();assert(!applicableNativeAuthoredRegions({children:f.i.children,design:{...f.i.design,nativeAuthoredRegions:drop}}));
 const bad=structuredClone(token);bad.groups[0].region=undefined;assert(!validateNativeAuthoredRegions(bad));
});
