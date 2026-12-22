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
