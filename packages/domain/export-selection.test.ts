import test from "node:test";
import assert from "node:assert/strict";
import { selectResumeExport, resumeExportFilename } from "./export-selection.ts";
import type { ResumeDraft } from "./types.ts";

const draft: ResumeDraft = {
  id:"private-id", folderId:"private-folder", revision:2, name:"private metadata", design:{ paper:"A4" }, photo:"data:private-image",
  children:[
    { id:"work", type:"section", text:"Experience", children:[
      { id:"email", type:"contact", text:"secret@example.test" },
      { id:"item", type:"bullet", text:"safe", provenance:"private provenance",
        richText:[{text:"safe",href:"https://private.test",bold:true}] },
      { id:"row",type:"paragraph",text:"row",trailingDetail:{text:"label",href:"https://private-link.test"} },
      { id:"hidden", type:"paragraph",text:"private hidden",hidden:true }
    ]},
    { id:"projects",type:"section",text:"private excluded heading" }
  ]
};
const opts = { format:"docx", sectionIds:["work"], includeContact:false,includeLinks:false,includeImages:false,paper:"Letter" } as const;
test("filtered export has no excluded source data, settings are private, and draft is not mutated",()=>{
  const original=JSON.stringify(draft);
  const output=selectResumeExport(draft,opts);
  assert.doesNotMatch(JSON.stringify(output),/private|secret/);
  assert.equal(output.filename,"resume.docx");
  assert.equal(output.mime,"application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(output.draft.design.paper,"Letter");
  assert.deepEqual(output.excluded,{sections:1,contactBlocks:1,linkTargets:2,images:1});
  assert.equal(output.draft.children[0]?.children?.[0]?.richText?.[0]?.bold,true);
  assert.equal(JSON.stringify(draft),original);
});
test("empty selection cannot render; filename cannot switch writer",()=>{
  assert.equal(selectResumeExport(draft,{...opts,sectionIds:[]}).empty,true);
  assert.equal(resumeExportFilename("../proof.pdf","latex"),"_proof.zip");
});

test("legacy Markdown link target never reaches a stripped resume or its metadata",()=>{
  const legacy = {...draft,children:[{id:"legacy",type:"paragraph" as const,text:"[Case study](https://private.test)"}]};
  const projected = selectResumeExport(legacy,{...opts,sectionIds:undefined});
  assert.doesNotMatch(JSON.stringify(projected),/private\.test/);
  assert.equal(projected.draft.children[0]?.text,"Case study");
  assert.equal(projected.excluded.linkTargets,1);
});
