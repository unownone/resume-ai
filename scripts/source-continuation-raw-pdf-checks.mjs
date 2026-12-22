import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
const origin=new URL(process.env.BASE_URL);
assert.equal(origin.hostname,"127.0.0.1");
async function api(key,body={}) {
  const r=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev","Content-Type":"application/json",Origin:origin.origin},body:JSON.stringify(body)});
  const value=await r.json();assert(r.ok,JSON.stringify(value));return value;
}
const b=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const p=await b.newPage({acceptDownloads:true});
const dir=mkdtempSync(join(tmpdir(),"raw-source-cont-browser-"));
const source=join(dir,"fictional-raw.pdf");
const build=spawnSync("python3",["-c",`
import sys
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
c=canvas.Canvas(sys.argv[1],pagesize=A4,invariant=1)
c.setFont("Helvetica",11)
c.drawString(48,760,"Synthetic note 37")
c.showPage()
c.setFont("Helvetica",11)
c.drawString(48,760,"Synthetic note 38")
label="Fictional source link"
c.drawString(48,730,label)
c.linkURL("https://example.com/raw-source-continuation",(47,726,51+c.stringWidth(label,"Helvetica",11),744),relative=0,thickness=0)
c.save()
`,source],{encoding:"utf8"});
assert.equal(build.status,0,build.stderr||String(build.error));
try{
  await p.goto(new URL("/resumes",origin).href);
  await p.getByRole("button",{name:"Import",exact:true}).click();
  const dialog=p.getByRole("dialog",{name:"Import resume"});
  await dialog.getByLabel("Extracted resume evidence or PDF, TeX, ZIP").setInputFiles(source);
  await dialog.getByText("0 sections",{exact:true}).waitFor();
  const preserve=dialog.getByRole("checkbox",{name:"Keep confirmed source continuation"});
  assert.equal(await preserve.count(),1, "Raw two-page paragraph source did not qualify");
  assert.equal(await preserve.getAttribute("aria-checked"),"false");
  await preserve.check();
  const typeSize=dialog.getByRole("checkbox",{name:"Use measured PDF text sizes"});
  assert.equal(await typeSize.isChecked(),false);
  await typeSize.check();
  assert.equal(await preserve.count(),0,"Measured text size can reflow; it cannot carry the private continuation");
  await typeSize.uncheck();
  await preserve.waitFor();
  assert.equal(await preserve.isChecked(),false,"Restored continuation still needs fresh explicit approval");
  await preserve.check();
  await dialog.getByLabel("Draft name").fill("Owner raw PDF continuation");
  await dialog.getByRole("checkbox",{name:/reviewed the candidate/i}).check();
  await dialog.getByRole("button",{name:"Create private draft"}).click();
  await dialog.waitFor({state:"hidden"});
  const d=(await api("workspace")).drafts.find(x=>x.name==="Owner raw PDF continuation");
  assert(d);
  assert.equal(d.revision,1);
  assert.equal(d.sourceContinuation,undefined);
  const ref={id:d.id,revision:d.revision};
  await p.goto(new URL("/resumes/"+d.id,origin).href);
  const pages=p.locator(".preview-frame .resume-sheet");
  await pages.nth(1).getByText("Synthetic note 38",{exact:true}).waitFor();
  assert.equal(await pages.count(),2);
  assert.equal(await pages.nth(1).getByRole("link",{name:"Fictional source link"}).getAttribute("href"),"https://example.com/raw-source-continuation");
  assert.equal(await pages.nth(0).getByText("Synthetic note 37",{exact:true}).count(),1);
  async function download(ctx,name,expectedPages){
    await ctx.getByRole("button",{name:"Export PDF",exact:true}).click();
    const link=ctx.getByRole("link",{name:"Download PDF"});
    await link.waitFor({timeout:90000});
    const event=p.waitForEvent("download");
    await link.click();
    const path=join(dir,name);
    await (await event).saveAs(path);
    const result=spawnSync("python3",["-c",`
import sys,fitz
with fitz.open(sys.argv[1]) as pdf:
 assert len(pdf)==int(sys.argv[2]),len(pdf)
 assert pdf[0].search_for("Synthetic note 37")
 assert pdf[-1].search_for("Synthetic note 38")
 if len(pdf)==2: assert not pdf[0].search_for("Synthetic note 38")
 links=[a for a in pdf[-1].get_links() if a.get("uri")=="https://example.com/raw-source-continuation"]
 assert any(rect.intersects(a["from"]) for rect in pdf[-1].search_for("Fictional source link") for a in links)
`,path,String(expectedPages)],{encoding:"utf8"});
    assert.equal(result.status,0,result.stderr||String(result.error));
    return readFileSync(path).toString("base64");
  }
  await download(p,"owner.pdf",2);
  await p.getByRole("button",{name:"Export options",exact:true}).click();
  const options=p.getByRole("dialog",{name:"Export options"});
  await options.getByLabel("Page size").selectOption("Letter");
  await options.getByRole("status").filter({hasText:"1 page."}).waitFor();
  const natural=await download(options,"natural.pdf",1);
  await options.getByRole("button",{name:"Close",exact:true}).click();
  assert.equal((await api("resume_preview",ref)).draft.revision,ref.revision);
  await api("publish",{...ref,slug:"fictional-continuation-proof",pdfBase64:natural});
  const publicResponse=await fetch(new URL("/api/public/fictional-continuation-proof",origin));
  assert(publicResponse.ok);
  const projection=await publicResponse.json();
  assert(!JSON.stringify(projection).includes("sourceContinuation"));
  assert.equal(projection.revision,ref.revision);
  console.log("Raw PDF upload and source hyperlink preserve page two in editor and quick PDF; changed export paper uses natural flow and public reader redacts.");
}finally{
  await b.close();
  rmSync(dir,{recursive:true,force:true});
}
