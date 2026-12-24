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
const opts = { format:"pdf", sectionIds:["work"], includeContact:false,includeLinks:false,includeImages:false,paper:"Letter" } as const;
test("filtered export has no excluded source data, settings are private, and draft is not mutated",()=>{
  const original=JSON.stringify(draft);
  const output=selectResumeExport(draft,opts);
  assert.doesNotMatch(JSON.stringify(output),/private|secret/);
  assert.equal(output.filename,"resume.pdf");
  assert.equal(output.mime,"application/pdf");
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

test("editable divider survives selected export projection without resurrecting excluded nodes",()=>{
 const changed=structuredClone(draft);changed.children[0].dividerAfter={color:"#175b83",widthPt:.548,gapPt:3};changed.children[1].dividerAfter={color:"#000000",widthPt:1,gapPt:1};
 for(const format of ["pdf","latex","docx"] as const){const out=selectResumeExport(changed,{...opts,format});assert.deepEqual(out.draft.children[0].dividerAfter,changed.children[0].dividerAfter);assert.equal(out.draft.children.length,1);}
});

test("selected exports preserve inline physical size and marks while removing links and excluded source metadata",()=>{
 const changed=structuredClone(draft),node=changed.children[0].children![1];
 node.richText=[{text:"safe",sizePt:8.962,bold:true,color:"#175b83",href:"https://private.test"}];
 for(const format of ["pdf","latex","docx"] as const){
  const projected=selectResumeExport(changed,{...opts,format});
  assert.deepEqual(projected.draft.children[0]?.children?.[0]?.richText,[{text:"safe",sizePt:8.962,bold:true,color:"#175b83"}]);
  assert.doesNotMatch(JSON.stringify(projected),/private|secret/);
 }
});

test("trailing detail keeps validated independent typography while excluded link destinations stay private",()=>{
 const changed=structuredClone(draft),row=changed.children[0].children![2];
 row.trailingDetail={text:"2022",href:"https://private.test",typography:{font:"Raleway",size:12.34,weight:700,italic:false,color:"#175b83"}};
 for(const format of ["pdf","latex","docx"] as const){
  const result=selectResumeExport(changed,{...opts,format});
  const detail=result.draft.children[0].children?.find(n=>n.id==="row")?.trailingDetail;
  assert.deepEqual(detail,{text:"2022",typography:row.trailingDetail.typography});
  assert.doesNotMatch(JSON.stringify(result),/private|secret/);
 }
});

test("inline heading relationship survives a complete export but cannot expose omitted predecessor",()=>{
 const source={...draft,children:[
   {id:"a",type:"section" as const,text:"First",children:[{id:"p",type:"paragraph" as const,text:"Body"}]},
   {id:"b",type:"section" as const,text:"Next",inlineAfter:"p",typography:{spaceBefore:0},children:[{id:"c",type:"paragraph" as const,text:"Continuation"}]}
 ]};
 for(const format of ["pdf","latex","docx"] as const){
  const all=selectResumeExport(source,{...opts,format,sectionIds:undefined});
  assert.equal(all.draft.children[1].inlineAfter,"p");
  const partial=selectResumeExport(source,{...opts,format,sectionIds:["b"]});
  assert.equal(partial.draft.children.length,1);
  assert.equal(partial.draft.children[0].inlineAfter,undefined);
  assert.equal(source.children[1].inlineAfter,"p");
 }
});

test("imported physical contact paragraph is omitted only inside a compact verified display lead, preserving ordinary body links",()=>{
 const source:ResumeDraft={...draft,photo:undefined,children:[
  {id:"name",type:"paragraph",text:"Fictional Candidate",typography:{size:24}},
  {id:"title",type:"paragraph",text:"Platform Engineer",typography:{size:14}},
  {id:"contact",type:"paragraph",text:"candidate@example.test Portfolio Example City",typography:{size:10},richText:[
   {text:"candidate@example.test",href:"mailto:candidate@example.test"},{text:" ",spacePt:10},
   {text:"Portfolio",href:"https://example.test/portfolio"},{text:" ",spacePt:10},{text:"Example City"}]},
  {id:"experience",type:"section",text:"Experience",children:[{id:"body",type:"paragraph",text:"Contact the team for documentation.",richText:[{text:"Contact the team",href:"mailto:team@example.test"},{text:" for documentation."}]}]}
 ],design:{...draft.design,flowPlan:[{mode:"single",blocks:["name","title","contact","experience"],newPage:false}]}};
 const original=JSON.stringify(source);
 for(const format of ["pdf","latex","docx"] as const){
  const result=selectResumeExport(source,{format,includeContact:false,includeLinks:true,includeImages:true});assert.equal(result.excluded.contactBlocks,1);
  assert.deepEqual(result.draft.children.map(n=>n.id),["name","title","experience"]);assert.doesNotMatch(JSON.stringify(result),/candidate@example|example.test\/portfolio|Example City|"contact"/);
  assert.equal(result.draft.children[2].children?.[0].richText?.[0].href,"mailto:team@example.test");
  assert.equal(result.draft.design.flowPlan,undefined);
  const all=selectResumeExport(source,{format,includeContact:true,includeLinks:true,includeImages:true});assert.equal(all.excluded.contactBlocks,0);
  assert.match(JSON.stringify(all),/candidate@example/);assert.deepEqual(all.draft.design.flowPlan,source.design.flowPlan);
 }
 assert.equal(JSON.stringify(source),original);
 const plain=structuredClone(source);plain.children[2].richText=undefined;plain.children[2].text="candidate@example.test | +91 98765 43210 | Example City";
 assert.equal(selectResumeExport(plain,{format:"pdf",includeContact:false,includeLinks:true,includeImages:true}).excluded.contactBlocks,1);
 const body=structuredClone(source);body.children.splice(2,0,{id:"summary",type:"paragraph",text:"Professional summary"});
 // Do not reach into body after a second noncontact display row.
 assert.equal(selectResumeExport(body,{format:"pdf",includeContact:false,includeLinks:true,includeImages:true}).excluded.contactBlocks,0);
 const subsequent=structuredClone(source);subsequent.children.push({id:"extra",type:"paragraph",text:"team@example.test"});
 assert(selectResumeExport(subsequent,{format:"pdf",includeContact:false,includeLinks:true,includeImages:true}).draft.children.some(n=>n.id==="extra"));
});
