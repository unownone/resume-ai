import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {unzipSync} from "fflate";
import {loadNativeAdvanceFace,planNativeAdvanceFragments,nativeAdvanceVersion} from "./native-advance.ts";
import {firstDisplayNodeSha256,nativeDisplayDocumentSha256,applicableNativeAdvanceWitnesses,type NativeAdvanceRow} from "../domain/flow-layout.ts";
import {encodeResumeDocx,inspectResumeDocx,prepareWordNativeAdvances,prepareWordHistoricalEmbedding} from "./export.ts";
import {selectResumeExport} from "../domain/export-selection.ts";
import {latex} from "../latex/index.ts";
import type {ResumeDraft} from "../domain/types.ts";
// Independently authored fictional five-year source fixture: direct lexical
// positions of the original two lines at authored 9.9626pt, no target fit.
const text="Backend-focused engineer with five years of experience delivering dependable multitenant services, migration tooling and developer workflows. Enjoys measurable operational outcomes and clear incident documentation.";
const tokens=[{"start":0,"end":16,"sourceWidthPt":83.54672,"sourceAdvancePt":86.33626},{"start":16,"end":25,"sourceWidthPt":41.47447,"sourceAdvancePt":44.27397},{"start":25,"end":30,"sourceWidthPt":19.70612,"sourceAdvancePt":22.51558},{"start":30,"end":35,"sourceWidthPt":17.31506,"sourceAdvancePt":20.1046},{"start":35,"end":41,"sourceWidthPt":25.93274,"sourceAdvancePt":28.73224},{"start":41,"end":44,"sourceWidthPt":9.66377,"sourceAdvancePt":12.46327},{"start":44,"end":55,"sourceWidthPt":52.38358,"sourceAdvancePt":55.19305},{"start":55,"end":66,"sourceWidthPt":46.19672,"sourceAdvancePt":48.99622},{"start":66,"end":77,"sourceWidthPt":55.71109,"sourceAdvancePt":58.51059},{"start":77,"end":89,"sourceWidthPt":52.45325,"sourceAdvancePt":55.25275},{"start":89,"end":99,"sourceWidthPt":42.61026,"sourceAdvancePt":45.41971},{"start":109,"end":117,"sourceWidthPt":31.94023,"sourceAdvancePt":34.72977},{"start":117,"end":121,"sourceWidthPt":17.58406,"sourceAdvancePt":20.38356},{"start":121,"end":131,"sourceWidthPt":46.98381,"sourceAdvancePt":49.78331},{"start":131,"end":142,"sourceWidthPt":51.50688,"sourceAdvancePt":55.23291},{"start":142,"end":149,"sourceWidthPt":30.93401,"sourceAdvancePt":33.73351},{"start":149,"end":160,"sourceWidthPt":55.05353,"sourceAdvancePt":57.85303},{"start":160,"end":172,"sourceWidthPt":52.78201,"sourceAdvancePt":55.58151},{"start":172,"end":181,"sourceWidthPt":46.49561,"sourceAdvancePt":49.2951},{"start":181,"end":185,"sourceWidthPt":17.58405,"sourceAdvancePt":20.38354},{"start":185,"end":191,"sourceWidthPt":23.3624,"sourceAdvancePt":26.1619},{"start":191,"end":200,"sourceWidthPt":37.44952,"sourceAdvancePt":40.24902}];
const draft:ResumeDraft={id:"native-source",folderId:"folder",name:"Fictional",revision:1,design:{font:"Inter",size:11,gap:14,margin:16,color:"#006b58",align:"left",paper:"Letter"},children:[
 {id:"summary",type:"paragraph",text,typography:{font:"Inter",weight:400,italic:false,size:9.9626,align:"left"},richText:[{text}]},
 {id:"next",type:"section",text:"Fictional section"}]};
const row:NativeAdvanceRow={blockId:"summary",blockSha256:firstDisplayNodeSha256(draft.children[0]),font:"Inter",weight:400,italic:false,sizePt:9.9626,assetSha256:"e20fa0b4fd2dd26e4d14b3ac3cc922509c3a63fa5e910e90c614544aa042dd45",version:"4.001",tokens};
const witness={documentSha256:nativeDisplayDocumentSha256(draft.design,draft.children),rows:[row]};
const reviewed={...draft,design:{...draft.design,nativeAdvanceWitnesses:witness}};
const fetcher=async(path:string)=>new Response(Uint8Array.from(await readFile(new URL("../../public"+path,import.meta.url))));
const face=await loadNativeAdvanceFace({family:"Inter",weight:400,italic:false},fetcher);
assert.ok(face);assert.equal(nativeAdvanceVersion(face),"4.001");
test("bounded source-native advance proof uses one-twip reviewed glyph fragments without changing source text/line separators",()=>{
 const plan=planNativeAdvanceFragments(text,row,face!);assert(plan);assert.equal(plan.fragments.length,20);
 assert(plan.fragments.every(f=>f.spacingTwips===-1&&f.end-f.start>=2&&f.end-f.start<=6));
 assert.equal(plan.parts.map(p=>p.text).join(""),text);
 const sentence=text.indexOf("workflows.");
 assert(!plan.fragments.some(f=>f.start>=sentence&&f.start<sentence+"workflows.".length));
 assert.equal(planNativeAdvanceFragments(text,{...row,version:"4.999"},face!),undefined);
 assert.equal(planNativeAdvanceFragments(text,{...row,assetSha256:"a".repeat(64)},face!),undefined);
 const forged={...row,tokens:[{...tokens[0],sourceAdvancePt:tokens[0].sourceAdvancePt-4}]};
 assert.equal(planNativeAdvanceFragments(text,forged,face!),undefined);
});
test("exact approved native advances are recomputed in Word only; stale selection and missing assets fall back without changing other formats",async()=>{
 assert.equal(applicableNativeAdvanceWitnesses(reviewed),witness);
 const ordinary=encodeResumeDocx(reviewed),clean=encodeResumeDocx(draft);assert.deepEqual(ordinary.bytes,clean.bytes);
 assert(ordinary.warnings.some(w=>w.includes("ordinary editable spacing")));
 const options=await prepareWordNativeAdvances(reviewed,fetcher),result=encodeResumeDocx(reviewed,options);
 assert.deepEqual(inspectResumeDocx(reviewed,options),result.warnings);
 const doc=new TextDecoder().decode(unzipSync(result.bytes)["word/document.xml"]);
 assert.equal((doc.match(/<w:spacing w:val="-1"\/>/g)??[]).length,20);
 assert.doesNotMatch(doc,/w:spacing w:val="-2"|<w:br w:type="column"/);
 assert.equal([...doc.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join(""),text+"Fictional section");
 assert.equal(latex(reviewed),latex(draft));assert(!unzipSync(result.bytes)["word/fontTable.xml"]);
 for(const option of [{format:"pdf" as const},{format:"latex" as const},{format:"docx" as const,paper:"A4" as const},{format:"docx" as const,sectionIds:[]}]){
  assert.equal(selectResumeExport(reviewed,{includeContact:true,includeLinks:true,includeImages:false,...option}).draft.design.nativeAdvanceWitnesses,undefined);
 }
 const modified=structuredClone(reviewed);modified.children[1].text="Changed other row";
 assert.equal(applicableNativeAdvanceWitnesses(modified),undefined);
});
test("literal unlinked wide separators transport through exact pinned editable Word blanks without relinking or changing other content",async()=>{
 const contact:ResumeDraft={...draft,children:[{id:"contact",type:"paragraph",text:"alpha@example.test Project portfolio Example City",typography:{font:"Inter",size:9.9626,weight:400,italic:false,letterSpacing:0},richText:[{text:"alpha@example.test",href:"mailto:alpha@example.test",color:"#175b83"},{text:" ",spacePt:9.9626},{text:"Project portfolio",href:"https://example.test/portfolio",color:"#175b83"},{text:" ",spacePt:9.9626},{text:"Example City",color:"#000000"}]}]};
 let reads=0;const options=await prepareWordNativeAdvances(contact,async path=>{reads++;return fetcher(path);});
 assert.equal(reads,1);const result=encodeResumeDocx(contact,options),files=unzipSync(result.bytes),decode=(x:Uint8Array)=>new TextDecoder().decode(x);
 const doc=decode(files["word/document.xml"]),relationships=decode(files["word/_rels/document.xml.rels"]);
 assert.equal((doc.match(/<w:spacing w:val="143"\/>/g)??[]).length,2);
 assert.equal((doc.match(/<w:hyperlink .*?<\/w:hyperlink>/g)??[]).length,2);
 assert.equal([...doc.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join(""),contact.children[0].text);
 assert.match(relationships,/mailto:alpha@example\.test/);assert.match(relationships,/https:\/\/example\.test\/portfolio/);
 assert.doesNotMatch(decode(unzipSync(encodeResumeDocx(contact).bytes)["word/document.xml"]),/w:spacing w:val="143"/);
 assert.deepEqual(inspectResumeDocx(contact,options),result.warnings);
 assert.deepEqual(encodeResumeDocx(contact,await prepareWordNativeAdvances(contact,async()=>new Response("bad"))).bytes,encodeResumeDocx(contact).bytes);
 assert(!files["word/fontTable.xml"]);
});

test("explicit opted-in historical positive separators preserve separate linked labels and colors without assuming ordinary installed version",async()=>{
 const text="alpha@example.test Professional portfolio Example City",contact:ResumeDraft={...draft,children:[{id:"contact",type:"paragraph",text,typography:{font:"Noto Sans (2.004)",size:9.9626,weight:400,italic:false,letterSpacing:0},richText:[{text:"alpha@example.test",href:"mailto:alpha@example.test",color:"#175b83"},{text:" ",spacePt:9.962},{text:"Professional portfolio",href:"https://example.test/portfolio",color:"#175b83"},{text:" ",spacePt:9.963},{text:"Example City",color:"#000000"}]}]};
 const decode=(x:Uint8Array)=>new TextDecoder().decode(x),ordinary=encodeResumeDocx(contact),options=await prepareWordHistoricalEmbedding(contact,fetcher),result=encodeResumeDocx(contact,options),files=unzipSync(result.bytes),doc=decode(files["word/document.xml"]),links=decode(files["word/_rels/document.xml.rels"]);
 assert.equal((doc.match(/<w:spacing w:val="147"\/>/g)??[]).length,2);
 assert.equal((doc.match(/<w:hyperlink .*?<\/w:hyperlink>/g)??[]).length,2);
 assert.equal([...doc.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join(""),text);
 assert.match(links,/mailto:alpha@example\.test/);assert.match(links,/https:\/\/example\.test\/portfolio/);
 assert.doesNotMatch(decode(unzipSync(ordinary.bytes)["word/document.xml"]),/w:spacing w:val="147"/);
 assert.deepEqual(inspectResumeDocx(contact,options),result.warnings);assert(files["word/fontTable.xml"]);
 // Opt-in fonts have passed the independent asset integrity verifier. A
 // wrong or missing source font cannot be used by the native blank planner.
 await assert.rejects(()=>prepareWordHistoricalEmbedding(contact,async()=>new Response("bad")));
});

test("exact stored positive sentence gap and independent lexical rounding coexist without double-spacing",async()=>{
 const token=tokens.find(t=>text.slice(t.start,t.end)==="workflows. ");assert(token);
 const offset=token.end-1,spacePt=token.sourceAdvancePt-token.sourceWidthPt,children=structuredClone(draft.children);
 children[0].richText=[{text:text.slice(0,offset)},{text:" ",spacePt},{text:text.slice(offset+1)}];
 const wrow={...row,blockSha256:firstDisplayNodeSha256(children[0])};
 const proof={documentSha256:nativeDisplayDocumentSha256(draft.design,children),rows:[wrow]},modified={...draft,children,design:{...draft.design,nativeAdvanceWitnesses:proof}};
 assert(applicableNativeAdvanceWitnesses(modified));
 const plan=planNativeAdvanceFragments(text,wrow,face!,new Map([[offset,spacePt]]));assert(plan);
 assert.equal(plan.fragments.length,20);assert.equal(plan.parts.map(p=>p.text).join(""),text);
 assert(plan.parts.some(p=>p.text===" "&&p.spacingTwips!==undefined&&p.spacingTwips>0));
 assert.equal(planNativeAdvanceFragments(text,wrow,face!,new Map([[offset,spacePt+.1]])),undefined);
 const bad=structuredClone(modified);bad.children[0].richText![1].spacePt!+=.1;bad.design.nativeAdvanceWitnesses!.documentSha256=nativeDisplayDocumentSha256(bad.design,bad.children);bad.design.nativeAdvanceWitnesses!.rows[0].blockSha256=firstDisplayNodeSha256(bad.children[0]);assert.equal(applicableNativeAdvanceWitnesses(bad),undefined);
 const opts=await prepareWordNativeAdvances(modified,fetcher),doc=new TextDecoder().decode(unzipSync(encodeResumeDocx(modified,opts).bytes)["word/document.xml"]);
 assert.match(doc,/<w:spacing w:val="[1-9][0-9]*"\/>/);assert.equal((doc.match(/<w:spacing w:val="-1"\/>/g)??[]).length,20);
 assert.equal([...doc.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join(""),text+"Fictional section");
});

import {planNativeSourceTitleAdvance} from "./native-advance.ts";
import type {NativeSourceTitleAdvanceRow} from "../domain/flow-layout.ts";
test("exact source bold title natural intervals retain em dash, trailing role blank and separate right cell",async()=>{
 const family="Noto Sans (2.004)",face=await loadNativeAdvanceFace({family,weight:700,italic:false},fetcher);assert(face);
 const text="Elm Bay Example Services — Financial Analyst ";
 const words=[
  [0,3,18.401,42.52],[4,7,18.3811,63.5113],[8,15,42.3711,84.4826],
  [16,24,40.5679,129.444],[25,26,9.9626,172.6022],[27,36,44.8319,185.1551],[37,44,37.4197,232.5773]
 ];
 const row:NativeSourceTitleAdvanceRow={blockId:"role",blockSha256:"a".repeat(64),font:family,weight:700,italic:false,sizePt:9.9626,assetSha256:face.identity.sha256,version:nativeAdvanceVersion(face)!,tailWidthPt:37.4197,tokens:words.slice(0,-1).map((w,i)=>({start:w[0],end:words[i+1][0],sourceWidthPt:w[2],sourceAdvancePt:words[i+1][3]-w[3]}))};
 const plan=planNativeSourceTitleAdvance(text,row,face,510);assert(plan);
 assert.equal(plan.map(r=>r.text).join(""),text);
 assert.deepEqual(plan.filter(r=>r.nativeSpacing!==undefined).map(r=>r.nativeSpacing),[-2,-2,-3,-3,-1,-4]);
 assert.equal(planNativeSourceTitleAdvance(text,row,face,200),undefined);
 assert.equal(planNativeSourceTitleAdvance(text,{...row,tailWidthPt:40},face,510),undefined);
 assert.equal(planNativeSourceTitleAdvance(text,{...row,tokens:[{...row.tokens[0],sourceAdvancePt:row.tokens[0].sourceAdvancePt-1},...row.tokens.slice(1)]},face,510),undefined);
 assert.equal(planNativeSourceTitleAdvance(text,{...row,assetSha256:"0".repeat(64)},face,510),undefined);
});
