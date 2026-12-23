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
