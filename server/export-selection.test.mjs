import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./local-db.ts";
import { operations, catalog } from "./service.ts";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import { latexZip } from "../packages/latex/index.ts";
import { encodeResumeDocx, inspectResumeDocx } from "../packages/word/export.ts";
import { wordNativeFixture } from "../test/fixtures/word-resume.mjs";

test("LaTeX ZIP uses the same authorized historical selection without saving", async () => {
  const db=database();
  const owner=operations(db,"owner","http://localhost",true);
  const other=operations(db,"stranger","http://localhost",true);
  const initial=await owner("workspace",{});
  const name="Fictional export authorization";
  const design={font:"Inter",size:10,gap:7,margin:6,align:"left",color:"#991122",paper:"A4"};
  const children=[
    {id:"name",type:"header",text:"Alex Example"},
    {id:"contact",type:"contact",text:"fake@example.invalid"},
    {id:"work",type:"section",text:"Experience",children:[
      {id:"public",type:"paragraph",text:"A fictional link",richText:[{text:"A fictional link",href:"https://example.invalid/private-target"}]}
    ]},
    {id:"excluded",type:"section",text:"Never include this section"},
  ];
  const saved=await owner("draft_save",{name,folderId:initial.folders[0].id,design,children});
  const draft=saved.drafts.find(d=>d.name===name);
  assert.ok(draft);
  await owner("draft_save",{id:draft.id,revision:draft.revision,name,folderId:draft.folderId,design,
    children:[{id:"new",type:"header",text:"A newer revision"}]});
  const before=await owner("workspace",{});
  const selection={sectionIds:["work"],includeContact:false,includeLinks:false,includeImages:false,paper:"Letter",filename:"fixture"};
  const tool = "export_latex_zip";
  assert.equal(catalog[tool].scope,"read");
  const args={id:draft.id,revision:draft.revision,...selection};
  const out=await owner(tool,args);
  const expected=selectResumeExport(draft,{...selection,format:"latex"});
  assert.equal(out.filename,expected.filename);
  assert.equal(out.mime??out.mimeType,expected.mime);
  assert.equal(out.revision,draft.revision);
  const actual=Buffer.from(out.base64,"base64");
  assert.deepEqual(actual,Buffer.from(latexZip(expected.draft)));
  assert.doesNotMatch(actual.toString("utf8"),/fake@example\.invalid|private-target|Never include this section|A newer revision/);
  await assert.rejects(other(tool,args),/Revision unavailable/);
  await assert.rejects(owner(tool,{...args,revision:draft.revision+100}),/Revision unavailable/);
  await assert.rejects(owner(tool,{...args,sectionIds:[]}),/Select content to export/);
  assert.deepEqual(await owner("workspace",{}),before);
});

test("licensed font opt-in uses exact owner revision and only selected referenced faces",async()=>{
  const {readFileSync}=await import("node:fs");
  const {readTexZip}=await import("../packages/latex/project-import.ts");
  const reads=[];
  const fetcher=async path=>{reads.push(path);return new Response(readFileSync(new URL("../public"+path,import.meta.url)))};
  const db=database(),owner=operations(db,"owner","http://localhost",true,false,fetcher);
  const other=operations(db,"other","http://localhost",true,false,fetcher);
  const design={font:"Noto Sans",size:10,gap:7,margin:6,align:"left",color:"#991122",paper:"A4"};
  const workspace=await owner("workspace",{});
  const data=await owner("draft_save",{name:"Fictional licensed export",folderId:workspace.folders[0].id,design,children:[
    {id:"keep",type:"section",text:"Selected",children:[{id:"content",type:"paragraph",text:"Example"}]},
    {id:"skip",type:"section",text:"Excluded",children:[{id:"excluded-font",type:"paragraph",text:"No",typography:{font:"Space Grotesk"}}]},
  ]});
  const draft=data.drafts.find(d=>d.name==="Fictional licensed export");
  const args={id:draft.id,revision:draft.revision,sectionIds:["keep"]};
  const normal=await owner("export_latex_zip",args);
  assert.equal(reads.length,0);
  assert.equal((await readTexZip(Buffer.from(normal.base64,"base64"))).has("fonts/notosans-normal-400.ttf"),false);
  await assert.rejects(other("export_latex_zip",{...args,includeFonts:true}),/Revision unavailable/);
  assert.equal(reads.length,0);
  const zipped=await owner("export_latex_zip",{...args,includeFonts:true});
  const zip=await readTexZip(Buffer.from(zipped.base64,"base64"));
  assert.equal(zipped.revision,draft.revision);
  assert.ok(zip.has("fonts/notosans-normal-400.ttf"));
  assert.ok(zip.has("fonts/notosans-OFL.txt"));
  assert.ok([...zip.keys()].every(name=>!name.includes("spacegrotesk")));
  assert.deepEqual(reads.length,7);
  const manifest=JSON.parse(new TextDecoder().decode(zip.get("fonts.json")));
  assert.ok(manifest.mappings.some(m=>m.family==="Noto Sans"&&m.resolved==="Noto Sans"));
  assert.equal((await owner("workspace",{})).drafts.find(d=>d.id===draft.id).revision,draft.revision);
  const unavailable=operations(db,"owner","http://localhost",true);
  await assert.rejects(unavailable("export_latex_zip",{...args,includeFonts:true}),/Licensed font assets unavailable/);
  const corrupt=operations(db,"owner","http://localhost",true,false,async()=>new Response("unverified"));
  await assert.rejects(corrupt("export_latex_zip",{...args,includeFonts:true}),/integrity/);
});

test("Word preflight and bytes match the exact owned historical UI snapshot without writes", async () => {
  const db=database();
  const owner=operations(db,"owner","http://localhost",true,true);
  const other=operations(db,"stranger","http://localhost",true);
  const initial=await owner("workspace",{});
  const name="Fictional DOCX authorization";
  const design={font:"Inter",size:10,gap:7,margin:6,align:"left",color:"#991122",paper:"A4"};
  const children=[{id:"name",type:"header",text:"Alex Fictional"},
    {id:"contact",type:"contact",text:"fake@example.invalid"},
    {id:"work",type:"section",text:"Experience",children:[
      {id:"link",type:"paragraph",text:"A fictional link",richText:[{text:"A fictional link",href:"https://example.invalid/private-target"}]},
      {id:"hidden",type:"paragraph",text:"NEVER INCLUDE HIDDEN",hidden:true}
    ]},
    {id:"excluded",type:"section",text:"Never include this section"},
    {id:"hidden-section",type:"section",text:"Hidden section",hidden:true}];
  const photo=wordNativeFixture.photo;
  const saved=await owner("draft_save",{name,folderId:initial.folders[0].id,design,children,photo});
  const draft=saved.drafts.find(d=>d.name===name); assert.ok(draft);
  const revised=await owner("draft_save",{id:draft.id,revision:draft.revision,name,folderId:draft.folderId,design,
    children:[{id:"new",type:"header",text:"A newer revision"}]});
  const current=revised.drafts.find(d=>d.id===draft.id);
  const locked=await owner("draft_lock",{id:draft.id,revision:current.revision,mode:"resume"});
  const live=locked.drafts.find(d=>d.id===draft.id);
  assert.equal(live.lockMode,"resume");
  const tableSnapshot=async()=>Object.fromEntries(await Promise.all(["workspaces","revisions","publications","published_pdf_artifacts"].map(async table=>[table,(await db.prepare(`SELECT * FROM ${table}`).all()).results])));
  const before=await tableSnapshot();
  const selection={sectionIds:["work"],includeContact:false,includeLinks:false,includeImages:false,paper:"Letter",filename:"fixture"};
  const tool="export_docx";
  assert.equal(catalog[tool].scope,"read");
  const args={id:draft.id,revision:draft.revision,...selection};
  const expected=selectResumeExport(draft,{...selection,format:"docx"});
  const preflight=await owner(tool,{...args,preflightOnly:true});
  assert.equal(Object.hasOwn(preflight,"base64"),false);
  assert.deepEqual(preflight,{filename:expected.filename,mimeType:expected.mime,revision:expected.revision,warnings:inspectResumeDocx(expected.draft)});
  const out=await owner(tool,args);
  assert.deepEqual(out.warnings,preflight.warnings);
  assert.equal(out.filename,expected.filename);assert.equal(out.mimeType,expected.mime);assert.equal(out.revision,draft.revision);
  const actual=Buffer.from(out.base64,"base64");
  assert.deepEqual(actual,Buffer.from(encodeResumeDocx(expected.draft).bytes));
  assert.doesNotMatch(actual.toString("utf8"),/fake@example\.invalid|private-target|Never include this section|A newer revision|NEVER INCLUDE HIDDEN|Hidden section|rIdPortrait/);
  for (const request of [args,{...args,preflightOnly:true}]) await assert.rejects(other(tool,request),/Revision unavailable/);
  await assert.rejects(owner(tool,{...args,revision:draft.revision+100}),/Revision unavailable/);
  await assert.rejects(owner(tool,{...args,sectionIds:[]}),/Select content to export/);
  for (const sectionIds of [["missing"],["hidden-section"],["contact"]]) await assert.rejects(owner(tool,{...args,sectionIds}),/Section selection unavailable/);
  await assert.rejects(owner(tool,{...args,children:[]}),/Unrecognized key/);
  await assert.rejects(owner(tool,{...args,uid:"stranger"}),/Unrecognized key/);
  const standard=await owner(tool,{id:draft.id,revision:draft.revision});
  const included=await owner(tool,{id:draft.id,revision:draft.revision,includeImages:true});
  assert.doesNotMatch(Buffer.from(standard.base64,"base64").toString("utf8"),/rIdPortrait|PRIVATE-FIXTURE/);
  assert.match(Buffer.from(included.base64,"base64").toString("utf8"),/rIdPortrait/);
  assert.doesNotMatch(Buffer.from(included.base64,"base64").toString("utf8"),/PRIVATE-FIXTURE/);
  const lockedExport=await owner(tool,{id:draft.id,revision:live.revision});
  assert.match(Buffer.from(lockedExport.base64,"base64").toString("utf8"),/A newer revision/);
  assert.deepEqual(await tableSnapshot(),before,"No workspace, revision, publication or private artifact changes, even after denied requests");
  await assert.rejects(owner("draft_save",{id:live.id,revision:live.revision,folderId:live.folderId,name:live.name,design:live.design,children:[{id:"edit",type:"header",text:"Unauthorised edit"}]}),/Resume locked/);
  assert.deepEqual(await tableSnapshot(),before);
});


test("Word transfer rejects over-limit and deleted exact revisions without publishing or saving",async()=>{
  const db=database(), call=operations(db,"synthetic","http://localhost",true);
  const workspace=await call("workspace",{});
  const fragment=(prefix,n)=>Array.from({length:n},(_,i)=>({id:`${prefix}-${i}`,type:"paragraph",text:"&".repeat(9000)}));
  const children=[{id:"part-a",type:"section",text:"Example A",children:fragment("a",30)},{id:"part-b",type:"section",text:"Example B",children:fragment("b",2)}];
  const draft=(await call("draft_save",{name:"Word transfer limit fixture",folderId:workspace.folders[0].id,design:workspace.templates[0].design,children})).drafts.find(d=>d.name==="Word transfer limit fixture");
  const before=await call("workspace",{});
  await assert.rejects(call("export_docx",{id:draft.id,revision:draft.revision}),/Word export exceeds the 1 MB transfer limit/);
  assert.deepEqual(await call("workspace",{}),before);
  const bounded=await call("export_docx",{id:draft.id,revision:draft.revision,sectionIds:["part-b"]});
  assert.ok(Buffer.from(bounded.base64,"base64").length<1_000_000);
  await call("remove",{collection:"drafts",id:draft.id});
  await assert.rejects(call("export_docx",{id:draft.id,revision:draft.revision}),/Revision unavailable/);
  await assert.rejects(call("export_docx",{id:draft.id,revision:draft.revision,preflightOnly:true}),/Revision unavailable/);
  assert.equal((await db.prepare("SELECT count(*) AS total FROM publications").first()).total,0);
});

test("explicit Word historical embedding preflight loads only selected exact owned revision assets and matches actual bytes without writes",async()=>{
 const {readFileSync}=await import("node:fs");
 const {unzipSync}=await import("fflate");
 const reads=[],fetcher=async path=>{reads.push(path);return new Response(readFileSync(new URL("../public"+path,import.meta.url)));};
 const db=database(),owner=operations(db,"historical-owner","http://localhost",true,true,fetcher),other=operations(db,"historical-stranger","http://localhost",true,false,fetcher);
 const workspace=await owner("workspace",{}),alias="Noto Sans (2.004)";
 const design={font:alias,size:10,gap:7,margin:6,align:"left",color:"#991122",paper:"A4"};
 const saved=await owner("draft_save",{name:"Fictional historical Word",folderId:workspace.folders[0].id,design,children:[
   {id:"keep",type:"section",text:"Selected",children:[{id:"regular",type:"paragraph",text:"Fictional body",typography:{font:alias,weight:400}},{id:"italic",type:"paragraph",text:"Fictional link",typography:{font:alias,weight:400,italic:true},richText:[{text:"Fictional link",href:"https://example.test"}]}]},
   {id:"skip",type:"section",text:"Excluded",children:[{id:"bi",type:"paragraph",text:"Excluded face",typography:{font:alias,weight:700,italic:true}}]},
 ]});
 const draft=saved.drafts.find(d=>d.name==="Fictional historical Word");assert(draft);
 const args={id:draft.id,revision:draft.revision,sectionIds:["keep"]};
 const normal=await owner("export_docx",args);
 assert.equal(reads.length,0);assert.equal(unzipSync(Buffer.from(normal.base64,"base64"))["word/fontTable.xml"],undefined);
 await assert.rejects(other("export_docx",{...args,includeExactReviewedFonts:true}),/Revision unavailable/);
 await assert.rejects(other("export_docx",{...args,includeExactReviewedFonts:true,preflightOnly:true}),/Revision unavailable/);
 await assert.rejects(owner("export_docx",{...args,revision:draft.revision+100,includeExactReviewedFonts:true}),/Revision unavailable/);
 assert.equal(reads.length,0);
 const before=await owner("workspace",{});
 const preflight=await owner("export_docx",{...args,includeExactReviewedFonts:true,preflightOnly:true});
 assert.equal("base64" in preflight,false);assert.equal(reads.length,4);
 assert.ok(reads.every(path=>path.includes("/fonts/historical/")&&!path.includes("italic-700")));
 const result=await owner("export_docx",{...args,includeExactReviewedFonts:true});
 assert.deepEqual(preflight.warnings,result.warnings);assert.equal(result.revision,draft.revision);
 assert.ok(Buffer.from(result.base64,"base64").length<=1_000_000);
 const parts=unzipSync(Buffer.from(result.base64,"base64"));
 assert.ok(parts["word/fontTable.xml"]);assert.ok(parts["word/fonts/notosans-2004-OFL.txt"]);
 assert.doesNotMatch(new TextDecoder().decode(parts["word/document.xml"]),/Excluded face/);
 assert.equal(Object.keys(parts).filter(p=>p.endsWith(".odttf")).length,3);
 assert.deepEqual(await owner("workspace",{}),before);
 const unavailable=operations(db,"historical-owner","http://localhost",true);
 await assert.rejects(unavailable("export_docx",{...args,includeExactReviewedFonts:true}),/assets unavailable/);
 const corrupt=operations(db,"historical-owner","http://localhost",true,false,async()=>new Response("corrupt"));
 await assert.rejects(corrupt("export_docx",{...args,includeExactReviewedFonts:true,preflightOnly:true}),/integrity/);
 // Taking another revision of this exact owner's content remains an explicit
 // snapshot choice. Deletion during async preparation revokes output.
 let deleted=false;
 const revoked=operations(db,"historical-owner","http://localhost",true,false,async path=>{
   if(!deleted){deleted=true;await owner("remove",{collection:"drafts",id:draft.id});}
   return fetcher(path);
 });
 await assert.rejects(revoked("export_docx",{...args,includeExactReviewedFonts:true}),/Revision unavailable/);
});

test("owner-reviewed native advance preflight uses exact selected source face assets, denies MCP fabrication and preserves historical/selection behavior",async()=>{
 const {readFileSync}=await import("node:fs"),{unzipSync}=await import("fflate");
 const {firstDisplayNodeSha256,nativeDisplayDocumentSha256}=await import("../packages/domain/flow-layout.ts");
 const reads=[],fetcher=async path=>{reads.push(path);return new Response(readFileSync(new URL("../public"+path,import.meta.url)));};
 const db=database(),owner=operations(db,"advance-owner","http://localhost",true,true,fetcher),mcp=operations(db,"advance-owner","http://localhost",true,false,fetcher),other=operations(db,"advance-other","http://localhost",true,false,fetcher);
 const initial=await owner("workspace",{}),text="Backend-focused engineer with five years",children=[{id:"summary",type:"paragraph",text,richText:[{text}],typography:{font:"Inter",size:9.9626,weight:400,italic:false,align:"left"}},{id:"work",type:"section",text:"Work"}],design={font:"Inter",size:11,gap:14,margin:16,align:"left",paper:"Letter",color:"#006b58"};
 const row={blockId:"summary",blockSha256:firstDisplayNodeSha256(children[0]),font:"Inter",sizePt:9.9626,weight:400,italic:false,assetSha256:"e20fa0b4fd2dd26e4d14b3ac3cc922509c3a63fa5e910e90c614544aa042dd45",version:"4.001",tokens:[{start:0,end:16,sourceWidthPt:83.5467,sourceAdvancePt:86.3363}]};
 const witness={documentSha256:nativeDisplayDocumentSha256(design,children),rows:[row]},input={name:"Fictional advances",folderId:initial.folders[0].id,design:{...design,nativeAdvanceWitnesses:witness},children};
 assert(catalog.draft_save.inputSchema.safeParse(input).success);
 await assert.rejects(mcp("draft_save",input),/owner's explicit source review/);
 const saved=(await owner("draft_save",input)).drafts.find(d=>d.name===input.name),args={id:saved.id,revision:saved.revision};
 const before=await owner("workspace",{});
 await assert.rejects(other("export_docx",{...args,preflightOnly:true}),/Revision unavailable/);assert.equal(reads.length,0);
 const preflight=await mcp("export_docx",{...args,preflightOnly:true});assert.equal("base64" in preflight,false);assert.equal(reads.length,1);
 const result=await mcp("export_docx",args);assert.deepEqual(result.warnings,preflight.warnings);assert.equal(reads.length,2);
 const parts=unzipSync(Buffer.from(result.base64,"base64")),document=new TextDecoder().decode(parts["word/document.xml"]);
 assert.match(document,/<w:spacing w:val="-1"\/>/);assert.equal(parts["word/fontTable.xml"],undefined);
 assert.deepEqual(await owner("workspace",{}),before);
 await mcp("export_docx",{...args,paper:"A4"});assert.equal(reads.length,2);
 let removed=false;
 const revoked=operations(db,"advance-owner","http://localhost",true,false,async path=>{if(!removed){removed=true;await owner("remove",{collection:"drafts",id:saved.id});}return fetcher(path);});
 await assert.rejects(revoked("export_docx",args),/Revision unavailable/);
});

test("owner-only reviewed PDF pitch witness rejects MCP injection and stale or incompatible selection",async()=>{
 const {firstDisplayNodeSha256,nativeDisplayDocumentSha256}=await import("../packages/domain/flow-layout.ts");
 const db=database(),owner=operations(db,"pitch-owner","http://localhost",true,true),mcp=operations(db,"pitch-owner","http://localhost",true,false);
 const initial=await owner("workspace",{}),alias="Noto Sans (2.004)",size=9.9626,pitch=11.9551;
 const children=["a","b"].map(id=>({id,type:"paragraph",text:"Fictional reviewed adjacent paragraph "+id,typography:{font:alias,size,weight:400,italic:false,lineHeight:1.2,letterSpacing:0}}));
 const design={font:alias,size:11,gap:14,margin:16,align:"left",paper:"A4",color:"#006b58",flowPlan:[{mode:"single",blocks:["a","b"],newPage:false}]};
 const witness={basis:"verified-pdf-source-lines",documentSha256:nativeDisplayDocumentSha256(design,children),groups:[{segment:0,region:"main",rows:children.map((n,i)=>({blockId:n.id,blockSha256:firstDisplayNodeSha256(n),sourceLines:2,previewLines:2,sourcePitchPt:pitch,sourceFirstBaselinePt:100+i*pitch*2,sourceLastBaselinePt:100+(i*2+1)*pitch}))}]};
 const input={name:"Fictional pitch review",folderId:initial.folders[0].id,design:{...design,nativePitchWitness:witness},children};
 assert(catalog.draft_save.inputSchema.safeParse(input).success);
 await assert.rejects(mcp("draft_save",input),/owner's explicit source review/);
 const saved=(await owner("draft_save",input)).drafts.find(d=>d.name===input.name);
 const current=await owner("resume_preview",{id:saved.id,revision:saved.revision});
 assert.deepEqual(current.draft.design.nativePitchWitness,witness);
 const changed=structuredClone(input);changed.children[0].text+=" changed";
 await assert.rejects(owner("draft_save",changed),/does not match complete editable source projection/);
});

test('owner-only literal regional review survives exact save, rejects MCP minting and changed source',async()=>{
 const {firstDisplayNodeSha256,nativeDisplayDocumentSha256}=await import('../packages/domain/flow-layout.ts');
 const db=database(),owner=operations(db,'region-owner','http://localhost',true,true),mcp=operations(db,'region-owner','http://localhost',true,false),initial=await owner('workspace',{});
 const font='Noto Sans (2.004)',size=9.9626,t={font,size,weight:400,lineHeight:1.2,letterSpacing:0};
 const a={id:'a',type:'paragraph',text:'First evidence',typography:{...t,spaceBefore:5.96}},b={id:'b',type:'paragraph',text:'Second evidence',typography:{...t,spaceBefore:2}},heading={id:'heading',type:'section',text:'Experience',typography:{font,size:11.9552,weight:700,letterSpacing:0},dividerAfter:{color:'#175b83',widthPt:.5479,gapPt:8.56},children:[a,b]};
 const children=[{id:'first',type:'paragraph',text:'First page',typography:t},heading],design={font,size:11,gap:14,margin:16,align:'left',paper:'A4',color:'#006b58',flowPlan:[{mode:'single',blocks:['first'],newPage:false},{mode:'single',blocks:['heading'],newPage:true}]};
 const witness={basis:'literal-tex-region',documentSha256:nativeDisplayDocumentSha256(design,children),groups:[{segment:1,anchorId:heading.id,anchorSha256:firstDisplayNodeSha256(heading),rows:[{blockId:a.id,blockSha256:firstDisplayNodeSha256(a),lineCount:1,sourcePitchPt:26.8992,basis:'literal-section-exit',sourceLineHeight:1.2},{blockId:b.id,blockSha256:firstDisplayNodeSha256(b),lineCount:1,sourcePitchPt:13.9477,basis:'literal-paragraph',sourceLineHeight:1.2}]}]};
 const input={name:'Fictional region review',folderId:initial.folders[0].id,children,design:{...design,nativeAuthoredRegions:witness}};
 assert(catalog.draft_save.inputSchema.safeParse(input).success);
 await assert.rejects(mcp('draft_save',input),/explicit source review/);
 const saved=(await owner('draft_save',input)).drafts.find(d=>d.name===input.name),current=await owner('resume_preview',{id:saved.id,revision:saved.revision});assert.deepEqual(current.draft.design.nativeAuthoredRegions,witness);
 const changed=structuredClone(input);changed.children[1].children[0].text+=' changed';await assert.rejects(owner('draft_save',changed),/does not match complete editable source projection/);
});

test('owner-only exact adjacent PDF source review persists; stale/reordered selection and MCP creation fail closed',async()=>{
 const {firstDisplayNodeSha256,nativeDisplayDocumentSha256}=await import('../packages/domain/flow-layout.ts');
 const db=database(),owner=operations(db,'pdf-adj-owner','http://localhost',true,true),mcp=operations(db,'pdf-adj-owner','http://localhost',true,false),initial=await owner('workspace',{});
 const font='Noto Sans (2.004)',t={font,size:9.9626,weight:400,lineHeight:1.2,letterSpacing:0};
 const a={id:'a',type:'paragraph',text:'First complete source row',typography:t},b={id:'b',type:'paragraph',text:'Second complete source row',typography:{...t,spaceBefore:2}},children=[{id:'first',type:'paragraph',text:'First page',typography:t},a,b],design={font,size:11,gap:14,margin:16,align:'left',paper:'A4',color:'#006b58',flowPlan:[{mode:'single',blocks:['first'],newPage:false},{mode:'single',blocks:['a','b'],newPage:true}]};
 const row=(n,y)=>({id:n.id,sha256:firstDisplayNodeSha256(n),sourceLines:1,previewLines:1,firstBaselinePt:y,lastBaselinePt:y});const witness={basis:'verified-pdf-adjacent-rows',documentSha256:nativeDisplayDocumentSha256(design,children),pairs:[{segment:1,previous:row(a,50),next:row(b,63.947)}]};
 const input={name:'Fictional adjacent PDF review',folderId:initial.folders[0].id,children,design:{...design,nativePdfAdjacent:witness}};assert(catalog.draft_save.inputSchema.safeParse(input).success);
 await assert.rejects(mcp('draft_save',input),/explicit source review/);const saved=(await owner('draft_save',input)).drafts.find(d=>d.name===input.name),current=await owner('resume_preview',{id:saved.id,revision:saved.revision});assert.deepEqual(current.draft.design.nativePdfAdjacent,witness);
 const changed=structuredClone(input);changed.children[2].text+=' changed';await assert.rejects(owner('draft_save',changed),/does not match complete editable source projection/);
});

test('owner-only marked PDF blank review survives exact save and rejects MCP minting or stale row hash',async()=>{
 const {firstDisplayNodeSha256,nativeDisplayDocumentSha256}=await import('../packages/domain/flow-layout.ts');const db=database(),owner=operations(db,'styled-owner','http://localhost',true,true),mcp=operations(db,'styled-owner','http://localhost',true,false),initial=await owner('workspace',{}),font='Noto Sans (2.004)',size=9.9626;
 const marked={id:'marked',type:'paragraph',text:'notebook with evidence.',typography:{font,size,weight:400,italic:false,letterSpacing:0,lineHeight:1.2},richText:[{text:'notebook',href:'https://example.test/book'},{text:' ',spacePt:2},{text:'with'},{text:' ',spacePt:2},{text:'evidence.',underline:true}]};
 const children=[{id:'first',type:'paragraph',text:'First page'},marked],design={font,size:11,gap:14,margin:16,align:'left',paper:'A4',color:'#006b58',typography:{underlineLinks:false},flowPlan:[{mode:'single',blocks:['first'],newPage:false},{mode:'single',blocks:['marked'],newPage:true}]};
 const witness={basis:'verified-pdf-styled-blanks',documentSha256:nativeDisplayDocumentSha256(design,children),rows:[{blockId:marked.id,blockSha256:firstDisplayNodeSha256(marked),font,sizePt:size,assetSha256:'a'.repeat(64),version:'2.004',words:[{start:0,end:8,sourceLeftPt:40,sourceWidthPt:45},{start:9,end:13,sourceLeftPt:87,sourceWidthPt:20},{start:14,end:23,sourceLeftPt:109,sourceWidthPt:42}]}]};
 const input={name:'Fictional marked PDF source review',folderId:initial.folders[0].id,children,design:{...design,nativeStyledBlanks:witness}};assert(catalog.draft_save.inputSchema.safeParse(input).success);await assert.rejects(mcp('draft_save',input),/explicit source review/);
 const saved=(await owner('draft_save',input)).drafts.find(d=>d.name===input.name),current=await owner('resume_preview',{id:saved.id,revision:saved.revision});assert.deepEqual(current.draft.design.nativeStyledBlanks,witness);
 const changed=structuredClone(input);changed.design.nativeStyledBlanks.rows[0].blockSha256='0'.repeat(64);await assert.rejects(owner('draft_save',changed),/does not match complete editable source projection/);
});

test('adjacent native PDF evidence cannot reference descendants of a hidden ancestor',async()=>{
 const {firstDisplayNodeSha256,nativeDisplayDocumentSha256,applicableNativePdfAdjacent}=await import('../packages/domain/flow-layout.ts');
 const {selectResumeExport}=await import('../packages/domain/export-selection.ts');
 const {project}=await import('./service.ts');
 const db=database(),owner=operations(db,'hidden-adjacent-owner','http://localhost',true,true),initial=await owner('workspace',{}),font='Noto Sans (2.004)',t={font,size:9.9626,weight:400,italic:false,lineHeight:1.2,letterSpacing:0};
 const a={id:'hidden-adjacent-a',type:'paragraph',text:'Fictional hidden first',typography:t},b={id:'hidden-adjacent-b',type:'paragraph',text:'Fictional hidden second',typography:{...t,spaceBefore:2}};
 const hidden={id:'hidden-ancestor',type:'section',text:'Hidden nested',hidden:true,children:[a,b]},section={id:'visible-root',type:'section',text:'Visible',children:[hidden]};
 const children=[{id:'first',type:'paragraph',text:'First page'},section],design={font,size:11,gap:14,margin:16,align:'left',paper:'A4',color:'#006b58',flowPlan:[{mode:'single',blocks:['first'],newPage:false},{mode:'single',blocks:[section.id],newPage:true}]};
 const row=(n,y)=>({id:n.id,sha256:firstDisplayNodeSha256(n),sourceLines:1,previewLines:1,firstBaselinePt:y,lastBaselinePt:y}),witness={basis:'verified-pdf-adjacent-rows',documentSha256:nativeDisplayDocumentSha256(design,children),pairs:[{segment:1,previous:row(a,50),next:row(b,63.947)}]};
 const input={folderId:initial.folders[0].id,name:'Fictional adjacency regression',children,design:{...design,nativePdfAdjacent:witness}};
 assert(catalog.draft_save.inputSchema.safeParse(input).success);
 assert.equal(applicableNativePdfAdjacent(input),undefined);
 await assert.rejects(owner('draft_save',input),/does not match complete editable source projection/);
 // A previously saved malformed witness must not expose hidden descendant
 // identifiers or text through either public projection or export selection.
 const stored={...input,id:'historical-hidden-proof',revision:1};
 const visible=project(stored);
 assert.equal(visible.design.nativePdfAdjacent,undefined);
 assert.doesNotMatch(JSON.stringify(visible),/hidden-adjacent-a|hidden-adjacent-b|Fictional hidden/);
 const selected=selectResumeExport(stored,{format:'docx',includeContact:true,includeLinks:true,includeImages:true});
 assert.equal(selected.draft.design.nativePdfAdjacent,undefined);
 assert.doesNotMatch(JSON.stringify(selected.draft),/hidden-adjacent-a|hidden-adjacent-b|Fictional hidden/);
});

test('literal authored region evidence cannot reference descendants of hidden list ancestors',async()=>{
 const {firstDisplayNodeSha256,nativeDisplayDocumentSha256,applicableNativeAuthoredRegions}=await import('../packages/domain/flow-layout.ts');
 const {selectResumeExport}=await import('../packages/domain/export-selection.ts');
 const {reviewedNativeAuthoredRegion}=await import('../packages/word/native-leading.ts');
 const {project}=await import('./service.ts');
 const db=database(),owner=operations(db,'hidden-authored-owner','http://localhost',true,true),initial=await owner('workspace',{}),font='Noto Sans (2.004)',t={font,size:9.9626,weight:400,italic:false,lineHeight:1.2,letterSpacing:0,spaceBefore:2};
 const a={id:'hidden-authored-a',type:'bullet',text:'Fictional hidden first',typography:t},b={id:'hidden-authored-b',type:'bullet',text:'Fictional hidden second',typography:t};
 const parent={id:'hidden-list',type:'list',text:'',hidden:true,listStyle:{marker:'bullet',indent:1.4,markerInset:5.22},children:[a,b]},body={id:'visible-body',type:'paragraph',text:'Visible body',typography:{...t,spaceBefore:5.96}};
 const section={id:'visible-section',type:'section',text:'Visible',typography:{font,size:11.9552,weight:700,letterSpacing:0},dividerAfter:{color:'#175b83',widthPt:.5479,gapPt:8.56},children:[body,parent]};
 const children=[{id:'first',type:'paragraph',text:'First page'},section],design={font,size:11,gap:14,margin:16,align:'left',paper:'A4',color:'#006b58',flowPlan:[{mode:'single',blocks:['first'],newPage:false},{mode:'single',blocks:[section.id],newPage:true}]};
 const row=(n,basis,pitch)=>({blockId:n.id,blockSha256:firstDisplayNodeSha256(n),lineCount:1,sourcePitchPt:pitch,sourceLineHeight:1.2,basis});
 const group={segment:1,anchorId:section.id,anchorSha256:firstDisplayNodeSha256(section),rows:[row(body,'literal-section-exit',26.8992),row(a,'literal-paragraph-list-entry',13.9477),row(b,'literal-item-gap',13.9477)]};
 const witness={basis:'literal-tex-region',documentSha256:nativeDisplayDocumentSha256(design,children),groups:[group]};
 const input={folderId:initial.folders[0].id,name:'Fictional authored privacy regression',children,design:{...design,nativeAuthoredRegions:witness}};
 assert(catalog.draft_save.inputSchema.safeParse(input).success);
 assert.equal(applicableNativeAuthoredRegions(input),undefined);
 assert.equal(reviewedNativeAuthoredRegion(group,[section],input.design,500,true),undefined);
 await assert.rejects(owner('draft_save',input),/does not match complete editable source projection/);
 const stored={...input,id:'historical-hidden-authored',revision:1},visible=project(stored);
 assert.equal(visible.design.nativeAuthoredRegions,undefined);assert.doesNotMatch(JSON.stringify(visible),/hidden-authored-a|hidden-authored-b|Fictional hidden/);
 const selected=selectResumeExport(stored,{format:'docx',includeContact:true,includeLinks:true,includeImages:true});
 assert.equal(selected.draft.design.nativeAuthoredRegions,undefined);assert.doesNotMatch(JSON.stringify(selected.draft),/hidden-authored-a|hidden-authored-b|Fictional hidden/);
 // The same visible structure and explicit authored rows are still valid;
 // rejection is exclusively inherited hidden state, not a blanket rule.
 const visibleChildren=structuredClone(children);delete visibleChildren[1].children[1].hidden;
 const visibleGroup={...group,anchorSha256:firstDisplayNodeSha256(visibleChildren[1])},visibleWitness={...witness,documentSha256:nativeDisplayDocumentSha256(design,visibleChildren),groups:[visibleGroup]};
 assert(applicableNativeAuthoredRegions({children:visibleChildren,design:{...design,nativeAuthoredRegions:visibleWitness}}));
 assert(reviewedNativeAuthoredRegion(visibleGroup,[visibleChildren[1]],design,500,true));
});
