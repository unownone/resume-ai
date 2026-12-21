import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {spawnSync} from "node:child_process";

const origin=new URL(process.env.BASE_URL);
assert.equal(origin.hostname,"127.0.0.1");
const b=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const p=await b.newPage();
const stages=[];
p.on("request",r=>{if(r.url()===new URL("/api/import_stage",origin).href)stages.push(r.postDataJSON());});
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
 c.drawString(230 if mode=="sidebar" and i in (3,7) else 36,A4[1]-top,label)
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
 }
 for(const stage of stages)assert.deepEqual(Object.keys(stage).sort(),["format","rows"]);
 console.log("Real local PDF role evidence: 1 header and 2 sections on clear source; 0 on flat or sidebar; staged original rows untouched.");
}finally{await b.close();}
