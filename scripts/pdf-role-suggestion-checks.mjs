import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {spawnSync} from "node:child_process";

const origin=new URL(process.env.BASE_URL);
assert.equal(origin.hostname,"127.0.0.1");
const b=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const p=await b.newPage();
const stages=[], saves=[];
p.on("request",r=>{if(r.url()===new URL("/api/import_stage",origin).href)stages.push(r.postDataJSON());
 if(r.url()===new URL("/api/draft_save",origin).href)saves.push(r.postDataJSON());});
async function api(key,body={}) {
 const r=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev","Content-Type":"application/json",Origin:origin.origin},body:JSON.stringify(body)});
 const result=await r.json();assert(r.ok,JSON.stringify(result));return result;
}
const exactLink="https://example.com/section-proof";
const flatten=nodes=>nodes.flatMap(node=>[node,...flatten(node.children??[])]);
const canonical=nodes=>nodes.map(({children,...node})=>({...node,children:canonical(children??[])}));
function fixture(mode){
 const r=spawnSync("python3",["-c",`
import sys,io
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
buf=io.BytesIO(); c=canvas.Canvas(buf,pagesize=A4,invariant=1); mode=sys.argv[1]
rows=[("Alex Taylor",24,68),("Projects",16,113),("Built dependable software.",12,133),
 ("Supported platform teams.",12,149),("Documented experiments.",12,165),("Education",16,201),
 ("Studied computing.",12,221),("Tutored student teams.",12,237),("Contributed to research.",12,253)]
for i,(label,size,top) in enumerate(rows):
 c.setFont("Helvetica",12 if mode=="flat" else size)
 x=230 if mode=="sidebar" and i in (3,7) else 36
 y=A4[1]-top; c.drawString(x,y,label)
 if i==2: c.linkURL("https://example.com/section-proof",(x-1,y-2,x+c.stringWidth(label,"Helvetica",12)+1,y+14),relative=0,thickness=0)
c.save(); sys.stdout.buffer.write(buf.getvalue())
`,mode]);
 assert.equal(r.status,0,r.stderr.toString());return r.stdout;
}
try{
 for(const mode of ["clear","flat","sidebar"]){
  const bytes=fixture(mode);await p.goto(new URL("/resumes",origin).href);
  await p.getByRole("button",{name:"Import",exact:true}).click();
  const dialog=p.getByRole("dialog",{name:"Import resume"});
  const response=p.waitForResponse(r=>r.url()===new URL("/api/import_stage",origin).href);
  await dialog.getByLabel("Extracted resume evidence or PDF").setInputFiles({name:mode+".pdf",mimeType:"application/pdf",buffer:bytes});
  const stage=await (await response).json();
  await dialog.getByRole("status").filter({hasText:"· Review"}).waitFor();
  assert.equal(stage.children.length,9);
  assert(stage.children.every(row=>row.type==="paragraph"));
  assert(stage.children.every(row=>row.typography===undefined));
  const result=await p.evaluate(async ({bytes,provenance})=>{
    const {extractBrowserPdfEvidence}=await import("/web/pdf-import.ts");
    const {suggestPdfRoles}=await import("/web/pdf-role-suggestions.ts");
    const source=await extractBrowserPdfEvidence(new File([Uint8Array.from(bytes)],"fictional.pdf",{type:"application/pdf"}));
    return suggestPdfRoles(source,provenance);
  },{bytes:[...bytes],provenance:stage.provenance});
  const got=result.suggestions.map(x=>[x.role,x.blockId]);
  assert.deepEqual(got,mode==="clear"?[
   ["header","import-row-1"],["section","import-row-2"],["section","import-row-6"],
  ]:[], mode+" "+JSON.stringify(result));
  const choice=dialog.getByRole("checkbox",{name:"Use suggested PDF section headings"});
  if (mode!=="clear") {assert.equal(await choice.count(),0);continue;}
  assert.equal(await choice.isChecked(),false);
  const reviewed=dialog.getByRole("checkbox",{name:/reviewed the candidate/i});
  await reviewed.check();
  const normalizedResponse=p.waitForResponse(r=>r.url()===new URL("/api/import_stage",origin).href);
  await choice.click();
  const normalized=await (await normalizedResponse).json();
  await dialog.getByText("2 sections",{exact:true}).waitFor();
  assert.equal(await reviewed.isChecked(),false);
  assert.equal(normalized.children.filter(row=>row.type==="section").length,2);
  assert.deepEqual(flatten(normalized.children).map(x=>[x.id,x.text,x.richText]),stage.children.map(x=>[x.id,x.text,x.richText]));
  assert.equal(flatten(normalized.children)[2].richText[0].href,exactLink);
  assert.equal(saves.length,0);
  await choice.uncheck();
  await dialog.getByText("0 sections",{exact:true}).waitFor();
  await dialog.getByText("Correct or omit extracted evidence",{exact:true}).click();
  const json=dialog.getByLabel("Evidence JSON");
  await json.fill(await json.inputValue()+" ");
  await dialog.getByRole("button",{name:"Review corrected evidence"}).click();
  await dialog.getByText("0 sections",{exact:true}).waitFor();
  assert.equal(await choice.count(),0);
  await dialog.getByLabel("Extracted resume evidence or PDF").setInputFiles({name:"clear-again.pdf",mimeType:"application/pdf",buffer:bytes});
  await choice.waitFor();
  assert.equal(await choice.isChecked(),false);
  await choice.click();
  await dialog.getByText("2 sections",{exact:true}).waitFor();
  await dialog.getByLabel("Draft name").fill("Fictional confirmed sections");
  await reviewed.check();
  await dialog.getByRole("button",{name:"Create private draft",exact:true}).click();
  await p.getByRole("status").filter({hasText:"Private draft created and verified"}).waitFor();
  const saved=(await api("workspace")).drafts.find(d=>d.name==="Fictional confirmed sections");
  const {draft}=await api("resume_preview",{id:saved.id,revision:saved.revision});
  assert.equal(draft.revision,saved.revision);
  assert.deepEqual(canonical(draft.children),canonical(normalized.children));
  assert.equal(saved.publishedRevision??null,null);
  await p.goto(new URL("/resumes/"+saved.id,origin).href);
  await p.getByText("Saved · Rev "+saved.revision,{exact:true}).waitFor();
  const reloaded=await api("resume_preview",{id:saved.id,revision:saved.revision});
  assert.deepEqual(reloaded.draft,draft);
 }
 assert.equal(saves.length,1);
 assert.deepEqual(Object.keys(saves[0]).sort(),["children","design","folderId","name"]);
 for(const stage of stages)assert.deepEqual(Object.keys(stage).sort(),["format","rows"]);
 console.log("Real raw PDF section opt-in: clear source accepts two, flat and sidebar abstain; resets until reviewed, preserves order/link and exact private draft.");
}finally{await b.close();}
