import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {unzipSync} from "fflate";
import {nativeCumulativePitchLeading} from "./native-leading.ts";
import {encodeResumeDocx,prepareWordHistoricalEmbedding} from "./export.ts";
import {applicableNativePitchWitness,validateNativePitchWitness,firstDisplayNodeSha256,nativeDisplayDocumentSha256,type NativePitchWitness} from "../domain/flow-layout.ts";
import {selectResumeExport} from "../domain/export-selection.ts";
import type {ResumeDraft,ResumeNode} from "../domain/types.ts";
const alias="Noto Sans (2.004)",size=9.9626,pitch=11.9551;
const rows:ResumeNode[]=[{id:"a",type:"paragraph",text:"First independent source paragraph with safe glyph envelopes.",typography:{font:alias,size,weight:400,italic:false,lineHeight:1.2,letterSpacing:0}},
 {id:"b",type:"paragraph",text:"Second adjacent source paragraph with safe glyph envelopes.",typography:{font:alias,size,weight:400,italic:false,lineHeight:1.2,letterSpacing:0}}];
const base:ResumeDraft={id:"pitch",folderId:"folder",revision:1,name:"Fictional",children:rows,design:{paper:"A4",margin:15,font:alias,flowPlan:[{mode:"single",blocks:["a","b"],newPage:false}]}};
const sample=(n:ResumeNode)=>({row:{text:n.text,family:alias,sizePt:size,weight:400 as const,italic:false,trackingPt:0},lineHeight:1.2,sourcePitchPt:pitch,sourceLines:2});
const witness:NativePitchWitness={basis:"verified-pdf-source-lines",documentSha256:nativeDisplayDocumentSha256(base.design,rows),groups:[{segment:0,region:"main",rows:rows.map((n,i)=>({blockId:n.id,blockSha256:firstDisplayNodeSha256(n),sourceLines:2,previewLines:2,sourcePitchPt:pitch,sourceFirstBaselinePt:100+i*pitch*2,sourceLastBaselinePt:100+(i*2+1)*pitch}))}]};
const draft={...base,design:{...base.design,nativePitchWitness:witness}};
const fetcher=async(asset:string)=>new Response(Uint8Array.from(await readFile(new URL("../../public"+asset,import.meta.url))));
const xml=(bytes:Uint8Array)=>new TextDecoder().decode(unzipSync(bytes)["word/document.xml"]);

test("math-only cumulative quantization selects safe adjacent legal ratios without exact or clipping rule",()=>{
 assert.deepEqual(nativeCumulativePitchLeading(rows.map(sample)),[211,210]);
 // Independent physical model: exact font box has 13.62pt, and
 // integer-twip components 10.70+2.95. Both legal auto pitch candidates
 // are glyph-safe; minimax prefers 210 first and never clips.
 assert.deepEqual(nativeCumulativePitchLeading(rows.map(sample),true),[210,211]);
 assert.equal(nativeCumulativePitchLeading(rows.map(n=>({...sample(n),sourceLines:1})),true),undefined);
 assert.equal(nativeCumulativePitchLeading(rows.map(n=>({...sample(n),sourcePitchPt:10})),true),undefined);
 assert.equal(nativeCumulativePitchLeading(rows.map(n=>({...sample(n),sourceLines:1}))),undefined);
 assert.equal(nativeCumulativePitchLeading(rows.map(n=>({...sample(n),sourcePitchPt:10}))),undefined);
 assert.equal(nativeCumulativePitchLeading(rows.map(n=>({...sample(n),row:{...sample(n).row,family:"Unknown"}}))),undefined);
 assert.equal(nativeCumulativePitchLeading(rows.map(n=>({...sample(n),row:{...sample(n).row,text:"unsupported 🚫"}}))),undefined);
});
test("native pitch witness binds reviewed complete hierarchy, exact line counts, geometry and non-overlap",()=>{
 assert(validateNativePitchWitness(witness));assert(applicableNativePitchWitness(draft));
 const fresh=()=>structuredClone(draft);
 for(const mutate of [
  (d:typeof draft)=>{d.children[0].text+=" changed";},
  (d:typeof draft)=>{d.children[0].hidden=true;},
  (d:typeof draft)=>{d.children[0].pageBreakBefore=true;},
  (d:typeof draft)=>{d.design.margin=14;},
  (d:typeof draft)=>{d.design.paper="Letter";},
  (d:typeof draft)=>{d.design.nativePitchWitness.groups[0].region="right";},
  (d:typeof draft)=>{d.design.nativePitchWitness.groups[0].rows[0].previewLines=1;},
  (d:typeof draft)=>{d.design.nativePitchWitness.groups[0].rows[0].sourceLastBaselinePt+=1;},
  (d:typeof draft)=>{d.design.nativePitchWitness.groups[0].rows.reverse();},
  (d:typeof draft)=>{d.design.nativePitchWitness.groups.push(structuredClone(d.design.nativePitchWitness.groups[0]));},
 ]){
  const d=fresh();mutate(d);assert.equal(applicableNativePitchWitness(d),undefined);
 }
 const forged=fresh();forged.children[0].richText=[{text:"Mismatched editable text"}];
 forged.design.nativePitchWitness.documentSha256=nativeDisplayDocumentSha256(forged.design,forged.children);
 forged.design.nativePitchWitness.groups[0].rows[0].blockSha256=firstDisplayNodeSha256(forged.children[0]);
 assert.equal(applicableNativePitchWitness(forged),undefined);
 const decimal=fresh();decimal.children[0].type="bullet";decimal.children[0].listStyle={marker:"decimal"};
 decimal.design.nativePitchWitness.documentSha256=nativeDisplayDocumentSha256(decimal.design,decimal.children);
 decimal.design.nativePitchWitness.groups[0].rows[0].blockSha256=firstDisplayNodeSha256(decimal.children[0]);
 assert.equal(applicableNativePitchWitness(decimal),undefined);
});
test("native pitch only projects exact embedded historical selected Word snapshot; other formats and stale choices strip",async()=>{
 const ordinary=xml(encodeResumeDocx(draft).bytes);
 assert.doesNotMatch(ordinary,/w:line="210"/);
 const exact=await prepareWordHistoricalEmbedding(draft,fetcher);
 const out=encodeResumeDocx(draft,exact),word=xml(out.bytes);
 assert.match(word,/w:line="211" w:lineRule="auto"/);assert.match(word,/w:line="210" w:lineRule="auto"/);
 assert.doesNotMatch(word,/w:lineRule="exact"/);
 assert(!word.includes("nativePitchWitness"));
 const invalid=structuredClone(draft);invalid.children[0].text+=" changed";
 assert.doesNotMatch(xml(encodeResumeDocx(invalid,exact).bytes),/w:line="210"/);
 for(const format of ["pdf","latex"] as const){
  const selected=selectResumeExport(draft,{format,includeContact:true,includeLinks:true,includeImages:true});
  assert.equal(selected.draft.design.nativePitchWitness,undefined);
 }
 assert.equal(selectResumeExport(draft,{format:"docx",paper:"Letter",includeContact:true,includeLinks:true,includeImages:true}).draft.design.nativePitchWitness,undefined);
});

test('independent exact PDF lexical advance and cumulative pitch coexist only with whole-group native lexical preflight',async()=>{
 const {nativePitchLexicalSha256,applicableNativeAdvanceWitnesses}=await import('../domain/flow-layout.ts');
 const {loadNativeAdvanceFace,nativeAdvanceVersion,planNativeAdvanceFragments}=await import('./native-advance.ts');
 const {prepareWordNativeAdvances}=await import('./export.ts');
 const chosen=await loadNativeAdvanceFace({family:alias,weight:400,italic:false},fetcher);assert(chosen);
 const children=rows.map(n=>({...n,richText:[{text:n.text}]}));const physical={...base,children};
 const adv=(s:string)=>chosen.font.layout(s,{},'latn',null,'ltr').positions.reduce((sum,p)=>sum+p.xAdvance,0)/chosen.font.unitsPerEm*size;
 const lexical={documentSha256:nativeDisplayDocumentSha256(physical.design,children),rows:children.map(n=>({blockId:n.id,blockSha256:firstDisplayNodeSha256(n),font:alias,weight:400 as const,italic:false,sizePt:size,assetSha256:chosen.identity.sha256,version:nativeAdvanceVersion(chosen)!,tokens:[...n.text.matchAll(/[A-Za-z]+ /gu)].map(m=>({start:m.index!,end:m.index!+m[0].length,sourceWidthPt:adv(m[0].slice(0,-1)),sourceAdvancePt:adv(m[0])}))}))};
 for(const [i,l] of lexical.rows.entries())assert(planNativeAdvanceFragments(children[i].text,l,chosen));
 const combined:NativePitchWitness={...witness,documentSha256:lexical.documentSha256,groups:[{...witness.groups[0],rows:witness.groups[0].rows.map((r,i)=>({...r,blockSha256:firstDisplayNodeSha256(children[i]),sourceLexicalSha256:nativePitchLexicalSha256(lexical.rows[i])}))}]};
 const d={...physical,design:{...physical.design,nativeAdvanceWitnesses:lexical,nativePitchWitness:combined}};
 assert(applicableNativeAdvanceWitnesses(d));assert(applicableNativePitchWitness(d));
 const embed=await prepareWordHistoricalEmbedding(d,fetcher),lex=await prepareWordNativeAdvances(d,fetcher);
 assert.match(xml(encodeResumeDocx(d,{...embed,...lex}).bytes),/w:line="210" w:lineRule="auto"/);
 const onlyOne=new Map(lex.nativeAdvanceFaces);onlyOne.delete('a');assert.doesNotMatch(xml(encodeResumeDocx(d,{...embed,nativeAdvanceFaces:onlyOne}).bytes),/w:line="210"/);
 assert.doesNotMatch(xml(encodeResumeDocx(d,embed).bytes),/w:line="210"/);
 const missing=structuredClone(d);delete (missing.design as Partial<typeof d.design>).nativeAdvanceWitnesses;assert.equal(applicableNativePitchWitness(missing),undefined);
 const changed=structuredClone(d);changed.design.nativeAdvanceWitnesses.rows[0].tokens[0].sourceAdvancePt+=.02;assert.equal(applicableNativePitchWitness(changed),undefined);
 const adopted={...d,design:{...d.design,nativeAdvanceWitnesses:{...lexical,basis:'reviewed-adopted-font' as const}}};assert.equal(applicableNativePitchWitness(adopted),undefined);
});
