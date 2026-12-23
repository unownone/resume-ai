import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./local-db.ts";
import { operations, catalog } from "./service.ts";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import { latexZip } from "../packages/latex/index.ts";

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
  assert.equal(Object.hasOwn(catalog, "export_docx"), false);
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
