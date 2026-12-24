import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {proposeTexTypography,applyTexTypography} from "./tex-typography-review.ts";
import {reviewTexNativeAdoptedAdvances} from "./tex-native-adopted-advance-review.ts";
import {stageImport} from "../server/import-evidence.ts";
import {applicableNativeAdvanceWitnesses,validateNativeAdvanceWitnesses,nativeDisplayDocumentSha256} from "../packages/domain/flow-layout.ts";
import {encodeResumeDocx,prepareWordNativeAdvances} from "../packages/word/export.ts";
import {unzipSync} from "fflate";
const base=new URL("../test/fixtures/fictional-transfer-corpus/fictional-platform-5y/",import.meta.url);
const fetcher=async (path:string)=>new Response(readFileSync(new URL("../public"+path,import.meta.url)));
async function fixture(name:string){
 const b=readFileSync(new URL(name,base));
 const source=await prepareTexImport({name,size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});
 assert(source.evidence&&source.sourceTypography);
 const typed={...source,evidence:source.evidence,sourceTypography:source.sourceTypography};
 const stage=stageImport(typed.evidence),proposal=proposeTexTypography(typed,typed.evidence,stage.provenance,stage.children,typed.declaredPaper);
 const nodes=applyTexTypography(stage.children,proposal,true),design={...proposal.design,...proposal.margins,paper:typed.declaredPaper};
 return {source:typed,stage,proposal,nodes,design,review:typed.evidence};
}
test("independently declared TeX + ZIP review derives selected pinned glyph metrics, never PDF source measurements",async()=>{
 for(const name of ["resume.tex","resume.zip"]){
  const f=await fixture(name);
  const w=await reviewTexNativeAdoptedAdvances(f.source,f.review,f.stage.provenance,f.nodes,f.design,f.proposal,undefined,fetcher);
  assert(w);assert.equal(w.basis,"reviewed-adopted-font");
  assert.equal(w.rows.length,1);assert.equal(w.rows[0].blockId,"import-row-5");assert(w.rows.every(r=>r.font==="Inter"));
  const draft={children:f.nodes,design:{...f.design,nativeAdvanceWitnesses:w}};
  assert.equal(applicableNativeAdvanceWitnesses(draft),w);
  const options=await prepareWordNativeAdvances(draft,fetcher);const result=encodeResumeDocx(draft,options);
  assert(result.warnings.some(w=>w.includes("does not identify the original source font version")));
  const doc=new TextDecoder().decode(unzipSync(result.bytes)["word/document.xml"]);assert.match(doc,/w:spacing w:val="-1"/);
  assert(!validateNativeAdvanceWitnesses({...w,basis:"guessed-source"}));
  const changed=structuredClone(draft);changed.children[0].text+=" edited";assert.equal(applicableNativeAdvanceWitnesses(changed),undefined);
 }
});
test("changed source, unmatched adopted typography, missing static asset and invalid source merges cannot earn a proof",async()=>{
 const f=await fixture("resume.tex"),run=(nodes=f.nodes,proposal=f.proposal,review=f.review,load=fetcher,refs=f.stage.provenance)=>reviewTexNativeAdoptedAdvances(f.source,review,refs,nodes,f.design,proposal,undefined,load);
 const invalid=structuredClone(f.review);invalid.rows[0].runs[0].text+=" edited";assert.equal(await run(f.nodes,f.proposal,invalid),undefined);
 const refs=structuredClone(f.stage.provenance);refs[0].blockId="wrong";assert.equal(await run(f.nodes,f.proposal,f.review,fetcher,refs),undefined);
 assert.equal(await run(f.nodes,{...f.proposal,rows:[]}),undefined);
 assert.equal(await run(f.nodes,f.proposal,f.review,async()=>new Response("not a font")),undefined);
});

test("adopted literal TeX glue witness is restricted to reviewed authored source geometry, with separately authorized marked preview and unchanged LaTeX",async()=>{
 const {applyExplicitTexHistoricalVersion}=await import("./historical-font-review.ts"),{proposeTexEditableFlow}=await import("./tex-flow-review.ts"),
 {proposeTexItemizeGeometry,measureTexItemizeGeometry}=await import("./tex-itemize-review.ts"),{applyTexMeasuredItemize}=await import("./tex-measured-spacing.ts"),
 {loadNativeAdvanceFace}=await import("../packages/word/native-advance.ts"),{prepareWordHistoricalEmbedding}=await import("../packages/word/export.ts"),
 {selectResumeExport}=await import("../packages/domain/export-selection.ts"),{latex}=await import("../packages/latex/index.ts");
 const original=readFileSync(new URL("../test/fixtures/fictional-transfer-corpus/fictional-finops-10y/resume.tex",import.meta.url),"utf8"),alias="Noto Sans (2.004)";
 async function build(raw:string){
  const parsed=await prepareTexImport(new File([raw],"source.tex"));if(!parsed.evidence)return;
  const source={...parsed,evidence:parsed.evidence},stage=stageImport(source.evidence),proposal=applyExplicitTexHistoricalVersion(proposeTexTypography(source,source.evidence,stage.provenance,stage.children,source.declaredPaper),alias);
  const styled=applyTexTypography(stage.children,proposal,true),design={font:alias,size:9.9626,gap:14,margin:16,color:"#006b58",align:"left" as const,...proposal.design,...proposal.margins,paper:source.declaredPaper,typography:{underlineLinks:false}},flowPlan=proposeTexEditableFlow(source,source.evidence,stage.provenance,stage.children,design);
  const lists=proposeTexItemizeGeometry(source,source.evidence,stage.provenance,styled,alias),face=await loadNativeAdvanceFace({family:alias,weight:400,italic:false},fetcher);assert(face);
  const measured=measureTexItemizeGeometry(lists,lists.map(p=>({listId:p.listId,font:p.font,sizePt:p.sizePt,weight:p.weight,italic:p.italic,glyph:"•",widthPt:face.font.glyphForCodePoint(0x2022).advanceWidth*p.sizePt/face.font.unitsPerEm})));
  return {source,stage,proposal,nodes:applyTexMeasuredItemize(styled,measured),design:{...design,flowPlan}};
 }
 const f=await build(original);assert(f);
 const witness=await reviewTexNativeAdoptedAdvances(f.source,f.source.evidence,f.stage.provenance,f.nodes,f.design,f.proposal,alias,fetcher);assert(witness?.texGlue);
 const adoptedBullet=witness.rows.filter(row=>row.adoptedListWidthPt!==undefined);
 assert.equal(adoptedBullet.length,10);
 const plain=witness.rows.filter(row=>row.plainRaggedWidthPt!==undefined);
 assert.equal(plain.length,12);
 const {modelPlainRaggedPreview}=await import("./pdf-source-lexical-preview.ts");
 const fExact=await loadNativeAdvanceFace({family:alias,weight:400,italic:false},fetcher);assert(fExact);
 const flat=(ns:typeof f.nodes):typeof f.nodes=>ns.flatMap(n=>[n,...flat(n.children??[])]);
 const eligible=plain.flatMap(row=>{
  const node=flat(f.nodes).find(n=>n.id===row.blockId)!;
  const shaped=(text:string)=>fExact.font.layout(text,{},"latn",null,"ltr").positions.reduce((sum,p)=>sum+p.xAdvance,0)*row.sizePt/fExact.font.unitsPerEm;
  const model=modelPlainRaggedPreview(node,row,fExact,text=>shaped(text)-(text===" "?0:.04),witness.texSentenceGaps?.rows.find(g=>g.blockId===row.blockId));
  if(!model)return [];
  assert.equal(model.runs.map(r=>r.text).join(""),node.text);
  assert.equal(modelPlainRaggedPreview(node,{...row,plainRaggedWidthPt:undefined},fExact,shaped),undefined);
  assert.equal(modelPlainRaggedPreview(node,row,{...fExact,identity:{...fExact.identity,sha256:"0".repeat(64)}},shaped),undefined);
  return [row.blockId];
 });
 assert(eligible.length>=8);

 const crossing=adoptedBullet.find(r=>r.blockId==="import-row-43");assert(crossing);
 assert(Math.abs(crossing.adoptedListWidthPt!-496.28852)<.05);
 const {adoptedNaturalBulletCrossesWidth,adoptedNaturalBulletStableWidth,planNativeAdvanceFragments}=await import("../packages/word/native-advance.ts");
 const staticFace=await loadNativeAdvanceFace({family:alias,weight:400,italic:false},fetcher);assert(staticFace);
 const allNodes=(nodes:typeof f.nodes):typeof f.nodes=>nodes.flatMap(n=>[n,...allNodes(n.children??[])]);
 for(const row of adoptedBullet){
  const node=allNodes(f.nodes).find(n=>n.id===row.blockId);assert(node);
  const correction=planNativeAdvanceFragments(node.text,row,staticFace);assert(correction);
  if(row===crossing){
   assert(adoptedNaturalBulletCrossesWidth(node.text,row.sizePt,row.adoptedListWidthPt!,staticFace));
   assert(!adoptedNaturalBulletStableWidth(node.text,row.sizePt,row.adoptedListWidthPt!,staticFace,correction.fragments));
  }else{
   assert(!adoptedNaturalBulletCrossesWidth(node.text,row.sizePt,row.adoptedListWidthPt!,staticFace));
   assert(adoptedNaturalBulletStableWidth(node.text,row.sizePt,row.adoptedListWidthPt!,staticFace,correction.fragments));
   assert(!adoptedNaturalBulletStableWidth(node.text,row.sizePt,row.adoptedListWidthPt!,staticFace,[]));
   assert(!adoptedNaturalBulletStableWidth(node.text,row.sizePt,row.adoptedListWidthPt!,staticFace,[{start:0,end:1,spacingTwips:-1}]));
   assert(!adoptedNaturalBulletStableWidth(node.text,10,row.adoptedListWidthPt!,staticFace,correction.fragments));
   assert(!adoptedNaturalBulletStableWidth(node.text+"!",row.sizePt,row.adoptedListWidthPt!,staticFace,correction.fragments));
   const first=node.text.split(" ").slice(0,5).join(" ");
   const width=staticFace.font.layout(first,{},"latn",null,"ltr").positions.reduce((a,p)=>a+p.xAdvance,0)*row.sizePt/staticFace.font.unitsPerEm;
   if(width>100)assert(!adoptedNaturalBulletStableWidth(node.text,row.sizePt,width,staticFace,correction.fragments));
  }
 }
 // A literal hyphen may be a legal wrap opportunity. The selected
 // compensation cannot touch punctuation itself, and either legal break
 // inventory must give the same natural membership before transport.
 for(const id of ["import-row-42","import-row-45","import-row-46","import-row-55"]){
  const row=adoptedBullet.find(r=>r.blockId===id);assert(row);
  const node=allNodes(f.nodes).find(n=>n.id===id);assert(node);
  const correction=planNativeAdvanceFragments(node.text,row,staticFace);assert(correction);
  assert(correction.fragments.every(v=>/^[A-Za-z0-9]{2,6}$/.test(node.text.slice(v.start,v.end))));
  assert(adoptedNaturalBulletStableWidth(node.text,row.sizePt,row.adoptedListWidthPt!,staticFace,correction.fragments));
  const hyphen=node.text.indexOf("-");assert(hyphen>0);
  const prefix=node.text.slice(0,hyphen+1);
  const riskyWidth=staticFace.font.layout(prefix,{},"latn",null,"ltr").positions.reduce((a,p)=>a+p.xAdvance,0)*row.sizePt/staticFace.font.unitsPerEm+.5;
  if(riskyWidth>100&&riskyWidth<600)assert(!adoptedNaturalBulletStableWidth(node.text,row.sizePt,riskyWidth,staticFace,correction.fragments));
  assert(!adoptedNaturalBulletStableWidth(node.text,row.sizePt,row.adoptedListWidthPt!,staticFace,[{start:hyphen-1,end:hyphen+1,spacingTwips:-1}]));
  assert(!adoptedNaturalBulletStableWidth(node.text.replace("-","--"),row.sizePt,row.adoptedListWidthPt!,staticFace,correction.fragments));
 }
 assert.equal(witness.texMarkedGlue?.model,"luaotfload-article-ragged-marked-v1");assert.equal(witness.texMarkedGlue?.rows.length,1);assert.equal(witness.texMarkedGlue?.rows[0].blockId,"import-row-61");
 assert.equal(witness.texGlue.model,"luaotfload-article-firstpass-v1");assert.equal(witness.texGlue.rows.length,1);assert.equal(witness.texGlue.rows[0].blockId,"import-row-31");
 // A distinct adopted title consent needs loaded one-line ink; the
 // natural word widths come only from the selected checksum-pinned face.
 const titleDesign={...f.design,typography:{...f.design.typography,date:f.proposal.date}};
 const titleNode=allNodes(f.nodes).find(n=>n.id==="import-row-48")!;
 const titleMetric={id:titleNode.id,segment:1,region:"main",lines:1,lineCount:1,baseline:100,
  nativeAuthoredInk:[{part:"body",text:titleNode.text,face:{font:alias,weight:700,italic:false},sizePt:titleNode.typography!.size!,ascentPt:7,descentPt:2,paint:{color:titleNode.typography!.color!,underline:false}}]} as unknown as import("./Preview.tsx").RegionParagraphMetric;
 const titleProof=await reviewTexNativeAdoptedAdvances(f.source,f.source.evidence,f.stage.provenance,f.nodes,titleDesign,f.proposal,alias,fetcher,[titleMetric]);
 assert(titleProof?.titleRows?.some(r=>r.blockId===titleNode.id));
 const role=allNodes(f.nodes).find(n=>n.id==="import-row-40")!;
 const date=titleDesign.typography.date!;
 assert(role.dates&&date);
 const roleMetric={...titleMetric,id:role.id,dateBaselinePt:100,nativeAuthoredInk:[
  {part:"body",text:role.text,face:{font:alias,weight:700,italic:false},sizePt:role.typography!.size!,ascentPt:7,descentPt:2,paint:{color:role.typography!.color!,underline:false}},
  {part:"date",text:role.dates,face:{font:alias,weight:400,italic:true},sizePt:date.size!,ascentPt:7,descentPt:2,paint:{color:date.color!,underline:false}}]} as unknown as import("./Preview.tsx").RegionParagraphMetric;
 const roleProof=await reviewTexNativeAdoptedAdvances(f.source,f.source.evidence,f.stage.provenance,f.nodes,titleDesign,f.proposal,alias,fetcher,[roleMetric]);
 assert(roleProof?.titleRows?.some(r=>r.blockId===role.id));
 const wrongBaseline=await reviewTexNativeAdoptedAdvances(f.source,f.source.evidence,f.stage.provenance,f.nodes,titleDesign,f.proposal,alias,fetcher,[{...roleMetric,dateBaselinePt:100.1}]);
 assert.equal(wrongBaseline?.titleRows,undefined);
 const {nativeAdoptedBoldTitleFits}=await import("../packages/word/native-leading.ts");
 assert(nativeAdoptedBoldTitleFits(role,titleDesign,510.2));
 assert(!nativeAdoptedBoldTitleFits({...role,dates:"2016–2019 ".repeat(30)},titleDesign,510.2));

 assert.equal(witness.titleRows,undefined);
 const titleDraft={children:f.nodes,design:{...titleDesign,nativeAdvanceWitnesses:titleProof}};
 const titleResult=encodeResumeDocx(titleDraft,{...await prepareWordHistoricalEmbedding(titleDraft,fetcher),...await prepareWordNativeAdvances(titleDraft,fetcher)});
 assert(titleResult.warnings.some(w=>w.includes("authored bold title")&&w.includes("does not identify original source font version")));
 for(const bad of [{...titleMetric,lineCount:2},{...titleMetric,nativeAuthoredInk:titleMetric.nativeAuthoredInk!.map(x=>({...x,face:{...x.face,font:"Noto Sans"}}))},{...titleMetric,nativeAuthoredInk:titleMetric.nativeAuthoredInk!.map(x=>({...x,paint:{...x.paint!,underline:true}}))}]) {
  const candidate=await reviewTexNativeAdoptedAdvances(f.source,f.source.evidence,f.stage.provenance,f.nodes,titleDesign,f.proposal,alias,fetcher,[bad]);
  assert.equal(candidate?.titleRows,undefined);
 }
 const forged=structuredClone(titleDraft);forged.design.nativeAdvanceWitnesses!.titleRows![0].tokens[0].sourceAdvancePt+=.02;
 const forgedResult=encodeResumeDocx(forged,{...await prepareWordHistoricalEmbedding(forged,fetcher),...await prepareWordNativeAdvances(forged,fetcher)});
 assert(!forgedResult.warnings.some(w=>w.includes("authored bold title adopts")));
 const draft={id:"fixture",folderId:"f",revision:1,name:"Fictional",children:f.nodes,design:{...f.design,nativeAdvanceWitnesses:witness}};
 assert(applicableNativeAdvanceWitnesses(draft));assert.equal(latex(draft),latex({...draft,design:f.design}));
 const options={...await prepareWordHistoricalEmbedding(draft,fetcher),...await prepareWordNativeAdvances(draft,fetcher)},result=encodeResumeDocx(draft,options);
 assert(result.warnings.some(w=>w.includes("literal TeX first-pass glue")));
 const doc=new TextDecoder().decode(unzipSync(result.bytes)["word/document.xml"]),bullet=doc.match(/<w:p>.*?<\/w:p>/g)!.find(p=>[...p.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join("").includes("Introduced a budget variance library"))!;
 assert(bullet);assert.match(bullet,/w:spacing w:val="-1[2456]"/);
 const marked=doc.match(/<w:p>.*?<\/w:p>/g)!.find(p=>[...p.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join("").includes("Organized six fictional analyst workshops"))!;
 assert(marked);assert.match(marked,/w:spacing w:val="-9"[^>]*\/>/);assert.match(marked,/<w:hyperlink/);assert.match(marked,/<w:u w:val="single"/);
 assert(result.warnings.some(w=>w.includes("ragged marked glue")));

 const naturalBullet=doc.match(/<w:p>.*?<\/w:p>/g)!.find(p=>[...p.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join("").includes("Supported annual budget planning"))!;
 assert(naturalBullet);assert.match(naturalBullet,/w:spacing w:val="-1"/);
 assert.match(naturalBullet,/<w:numPr>/);

 const ordinary=encodeResumeDocx(draft,await prepareWordNativeAdvances(draft,fetcher));assert(!ordinary.warnings.some(w=>w.includes("literal TeX first-pass glue")));
 const {loadMarkedPreviewRows,markedPreviewKey}=await import("./tex-marked-preview.ts");
 assert(witness.texMarkedGlue.preview);assert(markedPreviewKey(draft));
 const models=await loadMarkedPreviewRows(draft,fetcher);assert.equal(models.size,1);
 const modeled=models.get("import-row-61")!,source=allNodes(f.nodes).find(n=>n.id==="import-row-61")!;
 assert.equal(modeled.runs.map(r=>r.text).join(""),source.text);
 assert.equal(modeled.runs.filter(r=>r.spacePt!==undefined).length,modeled.secondLine.length-1);
 const marks=(runs:readonly import("../packages/domain/types.ts").RichTextRun[])=>runs.flatMap(r=>Array.from(r.text,c=>[c,r.href,!!r.underline,c===" "?undefined:r.color]));
 assert.deepEqual(marks(modeled.runs),marks(source.richText!));
 const projected=selectResumeExport(draft,{format:"pdf",includeContact:true,includeLinks:true,includeImages:false}).draft;
 assert(projected.design.nativeAdvanceWitnesses?.texMarkedGlue?.preview);assert.equal(projected.design.nativeAdvanceWitnesses?.rows.length,0);
 assert.equal((await loadMarkedPreviewRows(projected,fetcher)).size,1);
 // LaTeX is opt-in *per selected export*, never inherited from the
 // separate Word or browser consent. Exact licensed portable face bytes
 // must be available; default and failed proof keep native source unchanged.
 const {latexZip}=await import("../packages/latex/index.ts"),{loadPortableFonts}=await import("../packages/latex/portable-fonts.ts"),{projectReviewedLatexMarkedSpacing}=await import("../packages/latex/marked-source-spacing.ts");
 const latexOptions={format:"latex" as const,includeContact:true,includeLinks:true,includeImages:false};
 const ordinaryTex=selectResumeExport(draft,latexOptions).draft,markedTex=selectResumeExport(draft,{...latexOptions,useReviewedMarkedSpacing:true}).draft;
 assert.equal(ordinaryTex.design.nativeAdvanceWitnesses,undefined);
 assert.equal(markedTex.design.nativeAdvanceWitnesses?.texMarkedGlue?.preview,undefined);
 assert.equal(markedTex.design.nativeAdvanceWitnesses?.texMarkedGlue?.rows.length,1);
 assert.equal(markedTex.design.nativeAdvanceWitnesses?.rows.length,0);
 const assets=await loadPortableFonts(ordinaryTex,fetcher),before=structuredClone(markedTex),defaultZip=latexZip(ordinaryTex,assets);
 assert.deepEqual(latexZip(markedTex,assets),defaultZip);
 const changedZip=latexZip(markedTex,assets,{useReviewedMarkedSpacing:true}),defaultFiles=unzipSync(defaultZip),changedFiles=unzipSync(changedZip),decoder=new TextDecoder();
 assert.deepEqual(Object.keys(defaultFiles),Object.keys(changedFiles));
 for(const key of Object.keys(defaultFiles))if(key!=="main.tex"&&key!=="README.txt")assert.deepEqual(defaultFiles[key],changedFiles[key]);
 assert.match(decoder.decode(changedFiles["main.tex"]),/\\ResumeAIRunSpace\{2\.3314bp\}/u);
 assert.match(decoder.decode(changedFiles["README.txt"]),/separate reviewed source spacing selection/);
 assert.deepEqual(markedTex,before);
 const modeledTex=projectReviewedLatexMarkedSpacing(markedTex,assets);assert.equal(modeledTex.applied,1);
 assert.equal(allNodes(modeledTex.draft.children).find(n=>n.id===source.id)!.richText!.map(r=>r.text).join(""),source.text);
 const wrongAssets={...assets,files:assets.files.map(([path,data])=>[path,path.includes("notosans-2004-normal-400")?new Uint8Array(data.length):data] as const)};
 assert.equal(projectReviewedLatexMarkedSpacing(markedTex,wrongAssets).applied,0);
 const wrongLicense={...assets,files:assets.files.map(([path,data])=>[path,path.includes("notosans-2004-OFL")?new Uint8Array(data.length):data] as const)};
 assert.equal(projectReviewedLatexMarkedSpacing(markedTex,wrongLicense).applied,0);
 let warning="";const fallback=unzipSync(latexZip(markedTex,undefined,{useReviewedMarkedSpacing:true,onWarning:m=>warning=m}));
 assert(warning.includes("ordinary editable LaTeX spacing"));assert.deepEqual(fallback["main.tex"],unzipSync(latexZip(ordinaryTex))["main.tex"]);
 assert.equal(selectResumeExport(draft,{...latexOptions,includeLinks:false,useReviewedMarkedSpacing:true}).draft.design.nativeAdvanceWitnesses,undefined);
 assert.equal(selectResumeExport(draft,{...latexOptions,paper:"Letter",useReviewedMarkedSpacing:true}).draft.design.nativeAdvanceWitnesses,undefined);
 const {projectPublic,project}=await import("../server/service.ts");
 const stored=draft as unknown as Parameters<typeof projectPublic>[0],pub=projectPublic(stored);
 assert.deepEqual(project(stored).design.nativeAdvanceWitnesses,witness);
 assert.deepEqual(pub.design.nativeAdvanceWitnesses,{basis:"reviewed-adopted-font",documentSha256:witness.documentSha256,rows:[],texMarkedGlue:witness.texMarkedGlue});
 assert.equal((await loadMarkedPreviewRows(pub,fetcher)).size,1);
 const hidden=structuredClone(stored);hidden.children.push({id:"hidden-extra",type:"paragraph",text:"private",hidden:true});
 hidden.design.nativeAdvanceWitnesses!.documentSha256=nativeDisplayDocumentSha256(hidden.design,hidden.children);
 const hiddenPub=projectPublic(hidden);assert.equal(hiddenPub.design.nativeAdvanceWitnesses,undefined);assert(!JSON.stringify(hiddenPub).includes("private"));

 const prior=structuredClone(draft);delete prior.design.nativeAdvanceWitnesses!.texMarkedGlue!.preview;
 assert.equal(markedPreviewKey(prior),"");assert.equal((await loadMarkedPreviewRows(prior,fetcher)).size,0);
 assert.equal(selectResumeExport(prior,{format:"pdf",includeContact:true,includeLinks:true,includeImages:false}).draft.design.nativeAdvanceWitnesses,undefined);
 const stale=structuredClone(draft);allNodes(stale.children).find(n=>n.id==="import-row-61")!.text+=" edited";
 assert.equal((await loadMarkedPreviewRows(stale,fetcher)).size,0);
 const noLinks=selectResumeExport(draft,{format:"pdf",includeContact:true,includeLinks:false,includeImages:false}).draft;
 assert.equal((await loadMarkedPreviewRows(noLinks,fetcher)).size,0);
 const badFace=structuredClone(draft);badFace.design.nativeAdvanceWitnesses!.texMarkedGlue!.rows[0].assetSha256="0".repeat(64);
 assert.equal((await loadMarkedPreviewRows(badFace,fetcher)).size,0);
 assert.equal(selectResumeExport(draft,{format:"docx",paper:"Letter",includeContact:true,includeLinks:true,includeImages:false}).draft.design.nativeAdvanceWitnesses,undefined);
 const changed=structuredClone(draft);changed.design.marginLeft=(changed.design.marginLeft??15)+1;assert.equal(applicableNativeAdvanceWitnesses(changed),undefined);
 for(const raw of [
  original.replace("\\begin{document}","\\begin{document}\n\\spaceskip=3pt"),
  original.replace("\\begin{document}","\\begin{document}\n\\pretolerance=500"),
  original.replace("\\begin{document}","\\begin{document}\n\\fontdimen4\\font=1.6pt"),
  original.replace("\\setmainfont{Noto Sans}","\\setmainfont[WordSpace=2]{Noto Sans}"),
  original.replace("\\item Introduced a budget","\\raggedright\n\\item Introduced a budget"),
  original.replace("library with clear","library \\emph{with} clear"),
 ]){
  const bad=await build(raw);if(bad){const candidate=await reviewTexNativeAdoptedAdvances(bad.source,bad.source.evidence,bad.stage.provenance,bad.nodes,bad.design,bad.proposal,alias,fetcher);assert.equal(candidate?.texGlue,undefined);}
 }
});
