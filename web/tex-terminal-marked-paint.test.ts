import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {stageImport} from "../server/import-evidence.ts";
import {applyTexTypography,proposeTexTypography} from "./tex-typography-review.ts";
import {applyExplicitTexHistoricalVersion} from "./historical-font-review.ts";
import {verifiedTerminalMarkedPaint} from "./tex-measured-spacing.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import type {NativeAuthoredInkRun} from "./measure-native-authored-ink.ts";
const family="Noto Sans (2.004)";
test("actual computed marks must correspond to explicit literal source paint on the exact chosen face",async()=>{
 const bytes=readFileSync(new URL("../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/resume.tex",import.meta.url));
 const source=await prepareTexImport({name:"resume.tex",size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
 assert(source.evidence&&source.sourceTypography);
 const typed={...source,evidence:source.evidence,sourceTypography:source.sourceTypography},s=stageImport(typed.evidence),p=applyExplicitTexHistoricalVersion(proposeTexTypography(typed,typed.evidence,s.provenance,s.children,typed.declaredPaper),family);
 const children=applyTexTypography(s.children,p,true),flat=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>[n,...flat(n.children??[])]);
 const r=typed.evidence.rows.find(r=>typed.sourceTypography[r.sourceId]?.literalRaggedMarked)!;
 assert(r);const node=flat(children).find(n=>n.id===s.provenance.find(p=>p.sourceId===r.sourceId)?.blockId)!;
 assert(node&&node.richText?.length);
 // Synthetic ink controls only; the actual browser measures these attributes.
 const ink:NativeAuthoredInkRun[]=node.richText!.filter(r=>r.text.trim()).map(r=>({part:"body",text:r.text,face:{font:family,weight:400,italic:false},sizePt:node.typography!.size!,ascentPt:7.5,descentPt:2.2,paint:{color:r.color??"#000000",underline:!!r.underline,href:r.href}}));
 assert(verifiedTerminalMarkedPaint(node,r,ink));
 for(const mutate of [(m:NativeAuthoredInkRun[])=>delete m[0].paint,(m:NativeAuthoredInkRun[])=>m[0].face.font="Noto Sans",(m:NativeAuthoredInkRun[])=>m.find(r=>r.paint?.underline)!.paint!.underline=false,(m:NativeAuthoredInkRun[])=>m.find(r=>r.paint?.href)!.paint!.href="https://example.test/other",(m:NativeAuthoredInkRun[])=>m.find(r=>r.paint?.href)!.paint!.color="#000000",(m:NativeAuthoredInkRun[])=>m.pop()]){
  const bad=structuredClone(ink);mutate(bad);assert.equal(verifiedTerminalMarkedPaint(node,r,bad),false);
 }
 const bad:import("../server/import-evidence.ts").ImportEvidence["rows"][number]=structuredClone(r);bad.runs.find(r=>r.link)!.link!.evidence="ambiguous";assert(!verifiedTerminalMarkedPaint(node,bad,ink));
});

test("separate terminal marked geometry records independently modeled two lines and observed three, never a duplicate entry",async()=>{
 const {validateNativeAuthoredRegions}=await import("../packages/domain/flow-layout.ts");
 const hash="a".repeat(64),base={blockSha256:hash,lineCount:1,sourcePitchPt:24,basis:"literal-section-exit" as const,sourceLineHeight:1.2};
 const witness:{basis:"literal-tex-region";documentSha256:string;groups:{segment:number;anchorId:string;anchorSha256:string;rows:(typeof base & {blockId:string})[];terminalMarked:{row:typeof base & {blockId:string};previewLineCount:number}}[]}={basis:"literal-tex-region" as const,documentSha256:hash,groups:[{segment:1,anchorId:"anchor",anchorSha256:hash,rows:[{...base,blockId:"first"},{...base,blockId:"second"}],terminalMarked:{row:{...base,blockId:"last",lineCount:2},previewLineCount:3}}]};
 assert(validateNativeAuthoredRegions(witness));
 const matched=structuredClone(witness);matched.groups[0].terminalMarked.previewLineCount=2;assert(validateNativeAuthoredRegions(matched));
 for(const mutate of [(w:typeof witness)=>Object.assign(w.groups[0].terminalMarked,{previewLineCount:1}),(w:typeof witness)=>w.groups[0].terminalMarked.row.lineCount=3,(w:typeof witness)=>w.groups[0].terminalMarked.row.blockId="first",(w:typeof witness)=>w.groups[0].terminalMarked.row.sourcePitchPt=1]){
  const bad=structuredClone(witness);mutate(bad);assert(!validateNativeAuthoredRegions(bad));
 }
});
