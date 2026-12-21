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
const ws=await api("workspace");
const evidence={format:"pdf",rows:[
  {sourceId:"seam-heading",kind:"heading",page:1,runs:[{text:"Projects"}]},
  {sourceId:"seam-37",kind:"paragraph",page:1,runs:[{text:"Synthetic note 37"}]},
  {sourceId:"seam-38",kind:"paragraph",page:2,runs:[{text:"Synthetic note 38"}]},
]};
const stage=await api("import_stage",evidence);
let d=(await api("draft_save",{folderId:ws.folders[0].id,name:"Owner flow continuation",children:stage.children,
  design:{paper:"A4",font:"Inter",size:10,gap:7,margin:6,align:"left",color:"#9c243a"}})).drafts.at(-1);
d=(await api("draft_source_continuation_accept",{id:d.id,revision:d.revision,...evidence})).drafts.find(x=>x.id===d.id);
const ref={id:d.id,revision:d.revision};
const b=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const p=await b.newPage({acceptDownloads:true});
const dir=mkdtempSync(join(tmpdir(),"source-cont-browser-"));
try{
  await p.goto(new URL("/resumes/"+d.id,origin).href);
  const pages=p.locator(".preview-frame .resume-sheet");
  await pages.nth(1).getByText("Synthetic note 38",{exact:true}).waitFor();
  assert.equal(await pages.count(),2);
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
  console.log("Owner-only marker preserves page two in editor and quick PDF; changed export paper uses natural flow and public reader redacts.");
}finally{
  await b.close();
  rmSync(dir,{recursive:true,force:true});
}
