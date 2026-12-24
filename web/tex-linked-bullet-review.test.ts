import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {proposeTexTypography,applyTexTypography} from "./tex-typography-review.ts";
import {applyExplicitTexHistoricalVersion} from "./historical-font-review.ts";
import {proposeTexEditableFlow} from "./tex-flow-review.ts";
import {proposeTexItemizeGeometry,measureTexItemizeGeometry} from "./tex-itemize-review.ts";
import {applyTexMeasuredItemize} from "./tex-measured-spacing.ts";
import {reviewTexNativeAdoptedAdvances} from "./tex-native-adopted-advance-review.ts";
import {proveLiteralLinkedBullet} from "../packages/latex/literal-linked-bullet.ts";
import {loadNativeAdvanceFace} from "../packages/word/native-advance.ts";
import {encodeResumeDocx,prepareWordHistoricalEmbedding,prepareWordNativeAdvances} from "../packages/word/export.ts";
import {stageImport} from "../server/import-evidence.ts";
import {applicableNativeAdvanceWitnesses} from "../packages/domain/flow-layout.ts";
import {unzipSync} from "fflate";
import {selectResumeExport} from "../packages/domain/export-selection.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
const alias="Noto Sans (2.004)",base=new URL("../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/",import.meta.url);
const fetcher=async(path:string)=>new Response(readFileSync(new URL("../public"+path,import.meta.url)));
const raw="Published an illustrative \\href{https://example.test/jordan/forecast?doc=method\\&v=1}{forecast methodology} for feedback and peer review.";
const runs=[{text:"Published an illustrative ",color:"#000000"},{text:"forecast methodology",color:"#175b83",href:"https://example.test/jordan/forecast?doc=method&v=1"},{text:" for feedback and peer review.",color:"#000000"}];
const flat=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.flatMap(n=>[n,...flat(n.children??[])]);
test("closed literal link item keeps exact escaped query and rejects macros/unsafe marks",()=>{
 assert(proveLiteralLinkedBullet(raw,runs));
 for(const changed of [raw.replace("\\&","&"),raw.replace("Published","\\hspace{3pt}Published"),raw.replace(" for"," \\newline for"),raw.replace(" for"," %\n for"),raw.replace("https:","http:"),raw.replace("illustrative","illustrative,")])assert(!proveLiteralLinkedBullet(changed,runs),changed);
 assert(!proveLiteralLinkedBullet(raw,runs.map(r=>({...r,underline:true}))));
 assert(!proveLiteralLinkedBullet(raw,runs.map(r=>({...r,href:r.href?"https://example.test/different":undefined}))));
});
test("literal linked bullet requires exact loaded one-line paint and list geometry before native transport",async()=>{
 for(const filename of ["resume.tex","resume.zip"]){
  const bytes=readFileSync(new URL(filename,base)),parsed=await prepareTexImport(new File([bytes],filename));assert(parsed.evidence);
  const source={...parsed,evidence:parsed.evidence},stage=stageImport(source.evidence),proposal=applyExplicitTexHistoricalVersion(proposeTexTypography(source,source.evidence,stage.provenance,stage.children,source.declaredPaper),alias);
  const styled=applyTexTypography(stage.children,proposal,true),design0={font:alias,size:9.9626,gap:14,margin:16,color:"#006b58",align:"left" as const,...proposal.design,...proposal.margins,paper:source.declaredPaper,typography:{underlineLinks:false}};
  const flowPlan=proposeTexEditableFlow(source,source.evidence,stage.provenance,stage.children,design0);assert(flowPlan);
  const listProposals=proposeTexItemizeGeometry(source,source.evidence,stage.provenance,styled,alias),face=await loadNativeAdvanceFace({family:alias,weight:400,italic:false},fetcher);assert(face);
  const measured=measureTexItemizeGeometry(listProposals,listProposals.map(p=>({listId:p.listId,font:p.font,sizePt:p.sizePt,weight:p.weight,italic:p.italic,glyph:"•",widthPt:face.font.glyphForCodePoint(0x2022).advanceWidth*p.sizePt/face.font.unitsPerEm})));
  const nodes=applyTexMeasuredItemize(styled,measured),design={...design0,flowPlan},block=flat(nodes).find(n=>n.id==="import-row-52")!,ref=stage.provenance.find(r=>r.blockId===block.id)!;
  assert(source.sourceTypography[ref.sourceId].literalLinkedBullet);assert(block.richText);
  const metric:RegionParagraphMetric={id:block.id,segment:1,region:"main",left:42.5,top:340,height:12,baseline:350,lastBaseline:350,lineCount:1,lines:1,lineHeight:12,size:9.9626,marginBefore:2,
    markerGlyph:{font:alias,weight:400,italic:false,glyph:"•",sizePt:9.9626,widthPt:face.font.glyphForCodePoint(0x2022).advanceWidth*9.9626/face.font.unitsPerEm},
    nativeAuthoredInk:block.richText.map(r=>({part:"body",text:r.text,face:{font:alias,weight:400,italic:false},sizePt:9.9626,ascentPt:8,descentPt:1,paint:{color:r.color!,underline:false,href:r.href}}))};
  const review=(m:RegionParagraphMetric[]=[metric])=>reviewTexNativeAdoptedAdvances(source,source.evidence,stage.provenance,nodes,design,proposal,alias,fetcher,m);
  const witness=await review();assert.equal(witness?.texLinkedBullets?.length,1);assert.equal(witness?.texLinkedBullets?.[0].blockId,block.id);
  for(const bad of [{...metric,lineCount:2},{...metric,markerGlyph:undefined},{...metric,nativeAuthoredInk:undefined},{...metric,nativeAuthoredInk:metric.nativeAuthoredInk!.map(r=>({...r,paint:{color:"#ff0000",underline:false}}))}])assert(!(await review([bad]))?.texLinkedBullets);
  const draft={id:"fixture",folderId:"f",revision:1,name:"Fictional",children:nodes,design:{...design,nativeAdvanceWitnesses:witness}};assert(applicableNativeAdvanceWitnesses(draft));
  const pdf=selectResumeExport(draft,{format:"pdf",includeContact:true,includeLinks:true,includeImages:false});
  assert.equal(pdf.draft.design.nativeAdvanceWitnesses?.texLinkedBullets,undefined);
  const selected=selectResumeExport(draft,{format:"docx",paper:"Letter",includeContact:true,includeLinks:true,includeImages:false});
  assert.equal(selected.draft.design.nativeAdvanceWitnesses,undefined);
  const opts={...await prepareWordHistoricalEmbedding(draft,fetcher),...await prepareWordNativeAdvances(draft,fetcher)},result=encodeResumeDocx(draft,opts);
  assert(result.warnings.some(w=>w.includes("Reviewed adopted literal one-line TeX link item")));
  const xml=new TextDecoder().decode(unzipSync(result.bytes)["word/document.xml"]),paragraph=xml.match(/<w:p>.*?<\/w:p>/g)?.find(p=>p.includes("Publishe"));assert(paragraph);assert.match(paragraph,/<w:numPr>/);assert.match(paragraph,/<w:hyperlink/);assert.match(paragraph,/w:spacing w:val="-\d+"/);
 }
});
