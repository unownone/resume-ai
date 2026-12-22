import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {writeFileSync} from "node:fs";
import {join} from "node:path";
const base=new URL(process.env.BASE_URL);
assert.equal(base.hostname,"127.0.0.1");
const dest=process.env.MATRIX_LAYOUT_DIR;
assert(dest);
const b=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const p=await b.newPage({acceptDownloads:true});
const api=async(key,body={})=>{
 const r=await fetch(new URL("/api/"+key,base),{method:"POST",headers:{Authorization:"Bearer dev",Origin:base.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
 assert(r.ok,await r.clone().text());return r.json();
};
let failure=false;
try {
 for(const [lane,path] of [["latex","test/fixtures/fictional-public-layout.tex"],["pdf",join(dest,"fictional-public-layout.pdf")]]){
  try {
   await p.goto(new URL("/resumes",base).href);
   await p.getByRole("button",{name:"Import",exact:true}).click();
   const dialog=p.getByRole("dialog",{name:"Import resume"});
   await dialog.getByLabel("Extracted resume evidence or PDF, TeX, ZIP").setInputFiles(path);
   await dialog.getByText(lane==="latex"?"3 sections":"0 sections",{exact:true}).waitFor();
   const paper=dialog.getByRole("checkbox",{name:"Use source paper size: Letter"});
   assert.equal(await paper.getAttribute("aria-checked"),"false");
   await paper.check();
   const name="Synthetic public layout "+lane;
   await dialog.getByLabel("Draft name").fill(name);
   await dialog.getByRole("checkbox",{name:/reviewed the candidate/i}).check();
   await dialog.getByRole("button",{name:"Create private draft"}).click();
   await dialog.waitFor({state:"hidden"});
   const d=(await api("workspace")).drafts.find(x=>x.name===name);assert(d);assert.equal(d.revision,1);
   const ref={id:d.id,revision:d.revision};
   const before=(await api("resume_preview",ref)).draft;
   assert.equal(before.design.paper,"Letter");
   await p.goto(new URL("/resumes/"+d.id,base).href);
   const sheets=p.locator(".preview-frame .resume-sheet");
   await sheets.first().locator(".sheet-block").first().waitFor();
   const pages=await sheets.evaluateAll(els=>els.map(el=>({text:el.innerText,
    links:[...el.querySelectorAll("a[href]")].map(a=>({label:a.innerText,target:a.getAttribute("href")}))})));
   await p.getByRole("button",{name:"Export PDF",exact:true}).click();
   const link=p.getByRole("link",{name:"Download PDF"});
   await link.waitFor({timeout:90000});
   const event=p.waitForEvent("download");await link.click();await (await event).saveAs(join(dest,lane+"-final.pdf"));
   assert.deepEqual((await api("resume_preview",ref)).draft,before);
   writeFileSync(join(dest,lane+"-preview.json"),JSON.stringify({revision:d.revision,pages,chromium:b.version()},null,2));
  } catch(e){failure=true;writeFileSync(join(dest,lane+"-error.txt"),String(e));console.error(lane,e);}
 }
}finally{await b.close();}
if(failure)process.exitCode=1;
