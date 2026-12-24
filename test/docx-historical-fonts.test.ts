import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {unzipSync} from "fflate";
import {encodeResumeDocx,inspectResumeDocx,inspectWordHistoricalRequirements,prepareWordHistoricalEmbedding} from "../packages/word/export.ts";
import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import type {ResumeDraft} from "../packages/domain/types.ts";
const alias="Noto Sans (2.004)",family=historicalPortableFamilies[alias];
const base:Pick<ResumeDraft,"design"|"children">={design:{paper:"A4",font:alias},children:[
 {id:"a",type:"paragraph",text:"Fictional regular",typography:{font:alias,weight:400}},
 {id:"b",type:"paragraph",text:"Fictional bold",typography:{font:alias,weight:700}},
 {id:"c",type:"paragraph",text:"Fictional italic",typography:{font:alias,weight:400,italic:true},richText:[{text:"Fictional italic",href:"https://example.test"}]},
]};
const fetcher=async(asset:string)=>new Response(Uint8Array.from(await readFile(new URL("../public"+asset,import.meta.url))));
const sha=(data:Uint8Array)=>createHash("sha256").update(data).digest("hex");
const xml=(parts:Record<string,Uint8Array>,name:string)=>new TextDecoder().decode(parts[name]);
test("historical Word face maps original native family but never embeds by default",()=>{
 const result=encodeResumeDocx(base),parts=unzipSync(result.bytes);
 assert.match(xml(parts,"word/document.xml"),/w:ascii="Noto Sans"/);
 assert.doesNotMatch(xml(parts,"word/document.xml"),/Noto Sans \(2\.004\)/);
 assert.equal(parts["word/fontTable.xml"],undefined);
 assert.ok(result.warnings.some(w=>w.includes("Without licensed font embedding")));
});
test("explicit historical font selection fetches exactly the referenced faces, embeds original bytes, full license, links and deterministic compressed package",async()=>{
 const requirements=inspectWordHistoricalRequirements(base);
 assert.equal(requirements.filter(p=>p.kind==="font").length,3);
 const options=await prepareWordHistoricalEmbedding(base,fetcher);
 const first=encodeResumeDocx(base,options),second=encodeResumeDocx(base,options);
 assert.deepEqual(first.bytes,second.bytes);assert.ok(first.bytes.length<1_000_000);
 assert.deepEqual(inspectResumeDocx(base,options),first.warnings);
 const parts=unzipSync(first.bytes),table=xml(parts,"word/fontTable.xml"),relationships=xml(parts,"word/_rels/fontTable.xml.rels");
 assert.match(table,/<w:font w:name="Noto Sans">/);assert.doesNotMatch(table,/embedBoldItalic/);
 assert.match(xml(parts,"[Content_Types].xml"),/application\/vnd\.openxmlformats-officedocument\.obfuscatedFont/);
 assert.match(xml(parts,"word/document.xml"),/w:hyperlink/);
 assert.match(xml(parts,"word/_rels/document.xml.rels"),/https:\/\/example\.test/);
 assert.match(xml(parts,"word/settings.xml"),/w:embedTrueTypeFonts/);
 for(const style of ["Regular","Bold","Italic"]){
  const match=table.match(new RegExp('<w:embed'+style+' r:id="([^"]+)" w:fontKey="\\{([^}]+)\\}"'));
  assert.ok(match);
  const target=relationships.match(new RegExp('Id="'+match[1]+'" Type="[^"]+" Target="([^"]+)"'))?.[1];
  assert.ok(target);
  const raw=Uint8Array.from(parts["word/"+target!]),key=Buffer.from(match[2].replaceAll("-",""),"hex").reverse();
  for(let i=0;i<32;i++)raw[i]^=key[i%16];
  const expected=family.faces.find(f=>f.style===(style==="Italic"?"italic":"normal")&&f.weight===(style==="Bold"?700:400));
  assert.equal(sha(raw),expected?.sha256);
 }
 assert.equal(sha(parts["word/fonts/"+family.stem+"-OFL.txt"]),family.license.sha256);
 assert.ok(first.warnings.some(w=>w.includes("original licensed editable fonts")));
});
test("historical embedding refuses mixed versions, unsupported tampering or extra supplied assets",async()=>{
 const mixed=structuredClone(base);mixed.children.push({id:"d",type:"paragraph",text:"Default Noto",typography:{font:"Noto Sans"}});
 assert.throws(()=>inspectWordHistoricalRequirements(mixed),/share one native family/);
 const good=await prepareWordHistoricalEmbedding(base,fetcher);
 const corrupted=new Map(good.historicalFonts),entry=[...corrupted.keys()][0];
 const raw=Uint8Array.from(corrupted.get(entry)!);raw[0]^=1;corrupted.set(entry,raw);
 assert.throws(()=>encodeResumeDocx(base,{historicalFonts:corrupted}),/integrity/);
 const extra=new Map(good.historicalFonts);extra.set("extra",new Uint8Array(1));
 assert.throws(()=>encodeResumeDocx(base,{historicalFonts:extra}),/exactly the selected/);
});
test("all four exact font styles exceed existing DOCX cap and preflight refuses; ordinary export remains available",async()=>{
 const many=structuredClone(base);many.children.push({id:"d",type:"paragraph",text:"Fictional bold italic",typography:{font:alias,weight:700,italic:true}});
 const options=await prepareWordHistoricalEmbedding(many,fetcher);
 assert.throws(()=>inspectResumeDocx(many,options),/existing 1 MB transfer limit/);
 assert.throws(()=>encodeResumeDocx(many,options),/existing 1 MB transfer limit/);
 assert.ok(encodeResumeDocx(many).bytes.length<1_000_000);
});

test("historical preparation fails before buffering oversized license/asset responses",async()=>{
 await assert.rejects(prepareWordHistoricalEmbedding(base,async()=>new Response(new Uint8Array(16001))),/preparation limit/);
 await assert.rejects(prepareWordHistoricalEmbedding(base,async()=>new Response(new Uint8Array(1),{headers:{"content-length":"2000001"}})),/bounded embedding preparation budget/);
});

test("only explicit exact historical embedding transports reviewed lexical blanks as editable signed spacing",async()=>{
 const text="Introduced a budget";
 const draft:typeof base={design:{paper:"A4",font:alias},children:[
 {id:"source",type:"paragraph",text,typography:{font:alias,size:9.9626,weight:400},
 richText:[{text:"Introduced"},{text:" ",spacePt:1.853},{text:"a"},{text:" ",spacePt:1.853},{text:"budget"}]},
 {id:"unsafe",type:"paragraph",text:"AV budget",typography:{font:alias,size:9.9626,weight:400},
 richText:[{text:"AV"},{text:" ",spacePt:1.853},{text:"budget"}]},
 ]};
 const options=await prepareWordHistoricalEmbedding(draft,fetcher);
 const plain=encodeResumeDocx(draft),reviewed=encodeResumeDocx(draft,options);
 const plainXml=xml(unzipSync(plain.bytes),"word/document.xml"),native=xml(unzipSync(reviewed.bytes),"word/document.xml");
 assert.doesNotMatch(plainXml,/<w:spacing w:val="-/);
 assert.match(native,/<w:spacing w:val="-15"\/>[^]*?<w:t xml:space="preserve">d <\/w:t>/);
 assert.equal((native.match(/<w:spacing w:val="-15"\/>/g)??[]).length,2);
 assert.deepEqual([...native.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join(""),text+"AV budget");
 assert.match(native,/<w:t xml:space="preserve">AV<\/w:t>/);
 assert.ok(reviewed.warnings.some(w=>w.includes("verified editable character spacing")));
 assert.ok(reviewed.warnings.some(w=>w.includes("ordinary editable whitespace")));
 assert.deepEqual(inspectResumeDocx(draft,options),reviewed.warnings);
});

test("reviewed explicit one-line headings use exact licensed font proportional linebox, ambiguous or ordinary flow does not",async()=>{
 const draft:Pick<ResumeDraft,"design"|"children">={
  design:{font:alias,paper:"A4",margin:15,align:"left",flowPlan:[{mode:"single",blocks:["h"],newPage:false}]},
  children:[{id:"h",type:"section",text:"Expertise",typography:{font:alias,size:11.9552,weight:700,italic:false,letterSpacing:0},dividerAfter:{color:"#175b83",widthPt:.548,gapPt:8.559},
   children:[{id:"body",type:"paragraph",text:"Financial planning",typography:{font:alias,size:9.9626,weight:400,italic:false,letterSpacing:0,lineHeight:1.2}}]}],
 };
 const render=async(d:typeof draft,exact:boolean)=>xml(unzipSync(encodeResumeDocx(d,exact?await prepareWordHistoricalEmbedding(d,fetcher):undefined).bytes),"word/document.xml");
 const headingSpacing=(doc:string)=>doc.match(/<w:pStyle w:val="Heading1"\/>.*?<w:spacing [^>]+\/>/u)?.[0]??"";
 const good=headingSpacing(await render(draft,true));
 assert.match(good,/w:line="207" w:lineRule="auto"/);
 assert.match(good,/<w:pBdr>/);
 assert.match(headingSpacing(await render(draft,false)),/w:line="282" w:lineRule="atLeast"/);
 const ordinary=structuredClone(draft);delete ordinary.design.flowPlan;
 assert.match(headingSpacing(await render(ordinary,true)),/w:line="282" w:lineRule="atLeast"/);
 const wide=structuredClone(draft);wide.children[0].text="W".repeat(60);
 assert.match(headingSpacing(await render(wide,true)),/w:line="282" w:lineRule="atLeast"/);
 const linked=structuredClone(draft);linked.children[0].richText=[{text:"Expertise",href:"https://example.test"}];
 assert.match(headingSpacing(await render(linked,true)),/w:line="282" w:lineRule="atLeast"/);
});

import {firstDisplayNodeSha256,nativeDisplayDocumentSha256,applicableNativeMixedBaselines,type NativeMixedBaselines} from "../packages/domain/flow-layout.ts";
import {selectResumeExport} from "../packages/domain/export-selection.ts";
import {latex} from "../packages/latex/index.ts";
test("reviewed mixed source native baseline uses only the exact selected historical Word row; other formats and stale selection unchanged",async()=>{
 const prior={id:"p",type:"paragraph" as const,text:"process leadership, coaching and governance. These results are fictional",richText:[{text:"process leadership, coaching and governance. These results are fictional"}],typography:{font:alias,size:9.9626,weight:400,italic:false,lineHeight:1.2}};
 const mixed={id:"m",type:"paragraph" as const,text:"illustrations, not claims about a real employer. Experience",typography:{font:alias,size:9.9626,weight:400,italic:false,lineHeight:1,spaceBefore:0},richText:[{text:"illustrations, not claims about a real employer.",sizePt:9.9626,color:"#000000"},{text:" "},{text:"Experience",sizePt:11.9552,bold:true,color:"#192b3b"}]};
 const next={id:"role",type:"role" as const,text:"Juniper Example Partners — Senior Lead ",dates:"2022–2026",typography:{font:alias,size:9.9626,weight:700,italic:false,spaceBefore:15.19}};
 const draft:ResumeDraft={id:"native-mixed",folderId:"folder",name:"Fictional",revision:1,design:{font:alias,size:9.9626,gap:14,margin:16,color:"#006b58",align:"left",paper:"A4",typography:{date:{font:alias,size:9.9626,italic:true}},
 flowPlan:[{mode:"columns",lead:[],left:["l"],right:["r"],leftFraction:.3,gutterPt:20,readingOrder:"left-first",newPage:false}]},
 children:[{id:"l",type:"section",text:"Left"},{id:"r",type:"section",text:"Right",children:[prior,mixed,next]}]};
 const token:NativeMixedBaselines={documentSha256:nativeDisplayDocumentSha256(draft.design,draft.children),rows:[{previousId:prior.id,blockId:mixed.id,nextId:next.id,previousSha256:firstDisplayNodeSha256(prior),blockSha256:firstDisplayNodeSha256(mixed),nextSha256:firstDisplayNodeSha256(next),previousLines:3,sourcePreviousPitchPt:11.955017,sourceNextPitchPt:27.894958}]};
 const reviewed={...draft,design:{...draft.design,nativeMixedBaselines:token}};
 assert.equal(applicableNativeMixedBaselines(reviewed),token);
 const overlapping={...reviewed,design:{...reviewed.design,nativeAdvanceWitnesses:{documentSha256:token.documentSha256,rows:[{blockId:prior.id,blockSha256:firstDisplayNodeSha256(prior),font:alias,version:"2.004",assetSha256:"a".repeat(64),weight:400 as const,italic:false,sizePt:9.9626,tokens:[{start:0,end:8,sourceWidthPt:35,sourceAdvancePt:37}]}]}}};
 assert.equal(applicableNativeMixedBaselines(overlapping),undefined);
 assert.equal(latex(reviewed),latex(draft));
 const options=await prepareWordHistoricalEmbedding(reviewed,fetcher),encoded=encodeResumeDocx(reviewed,options),xmlText=xml(unzipSync(encoded.bytes),"word/document.xml");
 const target=[...xmlText.matchAll(/<w:p>.*?<\/w:p>/g)].map(m=>m[0]).find(s=>s.includes("illustrations,"))!;
 assert.match(target,/w:line="175" w:lineRule="auto"/);
 assert.equal((xmlText.match(/w:line="175" w:lineRule="auto"/g)??[]).length,1);
 const noEmbedding=xml(unzipSync(encodeResumeDocx(reviewed).bytes),"word/document.xml");assert.doesNotMatch(noEmbedding,/w:line="175" w:lineRule="auto"/);
 const projected=selectResumeExport(reviewed,{format:"docx",includeContact:true,includeLinks:true,includeImages:false});
 assert.equal(projected.draft.design.nativeMixedBaselines,token);assert.deepEqual(inspectResumeDocx(projected.draft,options),encoded.warnings);
 assert.equal(selectResumeExport(reviewed,{format:"pdf",includeContact:true,includeLinks:true,includeImages:false}).draft.design.nativeMixedBaselines,undefined);
 assert.equal(selectResumeExport(reviewed,{format:"docx",paper:"Letter",includeContact:true,includeLinks:true,includeImages:false}).draft.design.nativeMixedBaselines,undefined);
 const edited=structuredClone(reviewed);edited.children[1].children![0].text="Changed";assert.equal(applicableNativeMixedBaselines(edited),undefined);
 const continuous=structuredClone(reviewed);continuous.design.nativeMixedBaselines.rows[0].previousJustified=true;
 const reviewedContinuation=applicableNativeMixedBaselines(continuous);assert(reviewedContinuation);
 const emitted=encodeResumeDocx(continuous,options),continuationXml=xml(unzipSync(emitted.bytes),"word/document.xml"),paragraphs=[...continuationXml.matchAll(/<w:p>.*?<\/w:p>/g)].map(x=>x[0]);
 const priorParagraph=paragraphs.find(p=>p.includes("process leadership")),mixedParagraph=paragraphs.find(p=>p.includes("illustrations,"));assert(priorParagraph&&mixedParagraph&&priorParagraph!==mixedParagraph);
 assert.match(priorParagraph,/w:jc w:val="both"/);assert.match(priorParagraph,/w:line="211" w:lineRule="auto"/);
 assert.match(mixedParagraph,/w:line="175" w:lineRule="auto"/);
 assert.equal(latex(continuous),latex(draft));
 const ordinaryParagraphs=[...xml(unzipSync(encodeResumeDocx(continuous).bytes),"word/document.xml").matchAll(/<w:p>.*?<\/w:p>/g)].map(x=>x[0]);
 assert.doesNotMatch(ordinaryParagraphs.find(p=>p.includes("process leadership"))!,/w:jc w:val="both"/);
 assert.equal(selectResumeExport(continuous,{format:"pdf",includeContact:true,includeLinks:true,includeImages:false}).draft.design.nativeMixedBaselines,undefined);
 const child={id:"leaf",type:"bullet" as const,text:"Original"},parent={id:"role",type:"role" as const,text:"Role",children:[child]};
 assert.equal(firstDisplayNodeSha256(parent),firstDisplayNodeSha256({...parent,children:[{...child,children:[]}]}));
 assert.notEqual(firstDisplayNodeSha256(parent),firstDisplayNodeSha256({...parent,children:[{...child,text:"Changed",children:[]}]}));
});

test("reviewed mixed inline body preserves native proportional leading and distinct terminal border without a phantom between divider",async()=>{
 const draft:Pick<ResumeDraft,"design"|"children">={design:{paper:"A4",font:alias,margin:15,align:"left",flowPlan:[{mode:"single",blocks:["prior","heading"],newPage:false}]},children:[
  {id:"prior",type:"section",text:"Profile",typography:{font:alias,size:11.9552,weight:700,italic:false,letterSpacing:0},dividerAfter:{color:"#175b83",widthPt:.548,gapPt:6.567},
    children:[{id:"body",type:"paragraph",text:"Ordinary body words with reviewed pitch.",typography:{font:alias,size:9.9626,weight:400,italic:false,align:"justify",lineHeight:1.2,letterSpacing:0}}]},
  {id:"heading",type:"section",inlineAfter:"body",text:"Experience",typography:{font:alias,size:11.9552,weight:700,italic:false,spaceBefore:0,letterSpacing:0},dividerAfter:{color:"#175b83",widthPt:.548,gapPt:11.443},children:[{id:"next",type:"paragraph",text:"Independent next paragraph."}]}
 ]};
 const render=async(d:typeof draft,exact=true)=>xml(unzipSync(encodeResumeDocx(d,exact?await prepareWordHistoricalEmbedding(d,fetcher):undefined).bytes),"word/document.xml");
 const paragraphs=(doc:string)=>doc.match(/<w:p>.*?<\/w:p>/gu)!;
 const body=(doc:string)=>paragraphs(doc).find(p=>p.includes("Ordinary body words"))!;
 const parent=(doc:string)=>paragraphs(doc).find(p=>p.includes("Profile"))!;
 const good=await render(draft);
 assert.match(body(good),/w:line="211" w:lineRule="auto"/);
 assert.match(body(good),/<w:pBdr><w:bottom [^>]+\/><\/w:pBdr>/);
 assert.match(parent(good),/<w:between /);
 assert.equal((good.match(/ResumeAIInlineHeading/g)||[]).length,1);
 assert.equal((good.match(/>Experience<\/w:t>/g)||[]).length,1);
 const equal=structuredClone(draft);equal.children[1].dividerAfter!.gapPt=6.567;
 assert.match(body(await render(equal)),/<w:between /);
 const ordinary=structuredClone(draft);delete ordinary.design.flowPlan;
 assert.match(body(await render(ordinary)),/w:lineRule="atLeast"/);assert.match(body(await render(ordinary)),/<w:between /);
 const linked=structuredClone(draft);linked.children[0].children![0].richText=[{text:"Ordinary body words with reviewed pitch.",href:"https://example.test"}];
 assert.match(body(await render(linked)),/w:lineRule="atLeast"/);
 const noEmbedding=await render(draft,false);assert.match(body(noEmbedding),/w:lineRule="atLeast"/);assert.match(body(noEmbedding),/<w:between /);
});

test("reviewed adjacent source heading border rounding preserves combined physical interval only for its exact first child",async()=>{
 const draft:Pick<ResumeDraft,"design"|"children">={design:{font:alias,paper:"A4",margin:15,align:"left",flowPlan:[{mode:"single",blocks:["h"],newPage:false}]},children:[
  {id:"h",type:"section",text:"Reviewed heading",typography:{font:alias,size:11.9552,weight:700,italic:false,letterSpacing:0},
   dividerAfter:{color:"#175b83",widthPt:.548,gapPt:8.56},children:[
    {id:"body",type:"paragraph",text:"Exact adjacent paragraph.",typography:{font:alias,size:9.9626,weight:400,italic:false,spaceBefore:4.46,lineHeight:1.2,letterSpacing:0}},
    {id:"next",type:"paragraph",text:"Later paragraph.",typography:{font:alias,size:9.9626,weight:400,italic:false,spaceBefore:4.46,lineHeight:1.2,letterSpacing:0}}
   ]}
 ]};
 const render=async(d:typeof draft,exact=true)=>xml(unzipSync(encodeResumeDocx(d,exact?await prepareWordHistoricalEmbedding(d,fetcher):undefined).bytes),"word/document.xml");
 const paragraph=(doc:string,text:string)=>doc.match(/<w:p>.*?<\/w:p>/gu)!.find(p=>p.includes(text))!;
 const good=await render(draft);
 assert.match(paragraph(good,"Reviewed heading"),/w:space="9"/);
 assert.match(paragraph(good,"Exact adjacent"),/w:before="80"/);
 assert.match(paragraph(good,"Later paragraph"),/w:before="89"/);
 const ordinary=structuredClone(draft);delete ordinary.design.flowPlan;
 assert.match(paragraph(await render(ordinary),"Exact adjacent"),/w:before="89"/);
 assert.match(paragraph(await render(draft,false),"Exact adjacent"),/w:before="89"/);
 const broken=structuredClone(draft);broken.children[0].children![0].pageBreakBefore=true;
 assert.match(paragraph(await render(broken),"Exact adjacent"),/w:before="89"/);
 const tiny=structuredClone(draft);tiny.children[0].children![0].typography!.spaceBefore=.3;
 assert.match(paragraph(await render(tiny),"Exact adjacent"),/w:before="6"/);
 const stale=structuredClone(draft);stale.children[0].children![0].typography!.font="Unknown face";
 assert.match(paragraph(await render(stale),"Exact adjacent"),/w:before="89"/);
 const competing=structuredClone(draft);competing.children[0].children![0].dividerAfter={color:"#175b83",widthPt:.5,gapPt:1};
 assert.match(paragraph(await render(competing),"Exact adjacent"),/w:before="89"/);
});
test("inkless reviewed signed blanks preserve adjacent colored source glyphs and exact hyperlink/underline membership",async()=>{
 const link="https://example.test/mentoring",text="responsible data mentoring notebook illustrative datasets.";
 const draft:Pick<ResumeDraft,"design"|"children">={design:{font:alias,paper:"A4",typography:{underlineLinks:false}},children:[{
  id:"one",type:"paragraph",text,typography:{font:alias,size:9.9626,weight:400},richText:[
   {text:"responsible",color:"#000000"},{text:" ",spacePt:2.3312},{text:"data",color:"#000000"},{text:" ",spacePt:2.3312},
   {text:"mentoring",href:link,color:"#175b83"},{text:" ",spacePt:2.3312,href:link},{text:"notebook",href:link,color:"#175b83"},{text:" ",spacePt:2.3312},
   {text:"illustrative",color:"#000000",underline:true},{text:" ",spacePt:2.3312},{text:"datasets.",color:"#000000"}
  ]}]};
 const options=await prepareWordHistoricalEmbedding(draft,fetcher),out=encodeResumeDocx(draft,options),doc=xml(unzipSync(out.bytes),"word/document.xml");
 assert.equal([...doc.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join(""),text);
 const h=[...doc.matchAll(/<w:hyperlink [^>]+>(.*?)<\/w:hyperlink>/g)];assert.equal(h.length,1);
 assert.equal([...h[0][1].matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join(""),"mentoring notebook");
 assert.equal((doc.match(/<w:spacing w:val="-5"\/>/g)??[]).length,3);
 assert.match(h[0][1],/<w:spacing w:val="-5"\/>/);
 const underlined=[...doc.matchAll(/<w:r>[^]*?<\/w:r>/g)].filter(m=>m[0].includes('<w:u w:val="single"')).map(m=>m[0]);
 assert.equal(underlined.length,1);assert.match(underlined[0],/>illustrative<\/w:t>/);assert.doesNotMatch(underlined[0],/>illustrative <\/w:t>/);
 assert.doesNotMatch(xml(unzipSync(encodeResumeDocx(draft).bytes),"word/document.xml"),/<w:spacing w:val="-/);
});
