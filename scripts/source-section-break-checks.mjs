import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
const base=new URL(process.env.BASE_URL);
assert.equal(base.hostname,"127.0.0.1");
const api=async (kind,body)=>{
  const res=await fetch(new URL("/api/"+kind,base),{method:"POST",headers:{Authorization:"Bearer dev","Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await res.json();assert(res.ok,JSON.stringify(data));return data;
};
const ws=await api("workspace",{});
const b=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const p=await b.newPage({acceptDownloads:true});
const fixture=(ambiguous=false)=>({name:"fictional-evidence.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({
  format:"pdf",rows:[
    {sourceId:"heading-a",page:1,kind:"heading",runs:[{text:"Experience"}]},
    {sourceId:"body-a",page:1,kind:"paragraph",runs:[{text:"Synthetic note."}]},
    {sourceId:"heading-b",page:ambiguous?1:2,kind:"heading",runs:[{text:"Education"}]},
    {sourceId:"body-b",page:2,kind:"paragraph",runs:[{text:"Synthetic degree."}]},
  ],
}))});
try {
  const dialog=p.getByRole("dialog",{name:"Import resume"});
  async function load(ambiguous=false){
    await p.getByRole("button",{name:"Import",exact:true}).click();
    await dialog.getByLabel("Extracted resume evidence or PDF, TeX, ZIP").setInputFiles(fixture(ambiguous));
    await dialog.getByText("2 sections",{exact:true}).waitFor();
  }
  const option=dialog.getByRole("checkbox",{name:"Keep confirmed source section breaks"});
  await p.goto(new URL("/resumes",base).href);
  await load(true);
  assert.equal(await option.count(),0,"No option for a break between heading and its first child");
  await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
  const cols=await api("draft_save",{name:"Synthetic column control",folderId:ws.folders[0].id,children:[{id:"col-name",type:"header",text:"Column control"}],
    design:{layout:"double",font:"Inter",size:10,gap:7,margin:6,align:"left",color:"#9c243a",paper:"A4"}});
  await p.goto(new URL("/resumes/"+cols.drafts.find(d=>d.name==="Synthetic column control").id,base).href);
  await load();
  await dialog.getByRole("checkbox",{name:/replace content in/i}).check();
  assert.equal(await option.count(),0,"The replacement design uses columns");
  await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
  await p.goto(new URL("/resumes",base).href);
  await load();
  assert.equal(await option.getAttribute("aria-checked"),"false");
  await option.check();
  await dialog.getByLabel("Draft name").fill("Synthetic accepted source break");
  await dialog.getByRole("checkbox",{name:/reviewed the candidate/i}).check();
  await dialog.getByRole("button",{name:"Create private draft"}).click();
  await dialog.waitFor({state:"hidden"});
  const saved=(await api("workspace",{})).drafts.find(d=>d.name==="Synthetic accepted source break");
  assert(saved);
  const exact=await api("resume_preview",{id:saved.id,revision:saved.revision});
  assert.equal(exact.draft.revision,saved.revision);
  assert.equal(exact.draft.children[1].pageBreakBefore,true);
  await p.goto(new URL("/resumes/"+saved.id,base).href);
  await p.getByText("Saved · Rev "+saved.revision,{exact:true}).waitFor();
  const pages=p.locator(".preview-frame .resume-sheet");
  await pages.nth(1).getByText("Education",{exact:true}).waitFor();
  assert.equal(await pages.count(),2);
  assert.equal(await pages.nth(1).getByText("Synthetic degree.",{exact:true}).count(),1);
  assert.equal(await pages.nth(0).getByText("Education",{exact:true}).count(),0);
  const temp=mkdtempSync(join(tmpdir(),"section-break-proof-"));
  try {
    await p.getByRole("button",{name:"Export PDF"}).click();
    const link=p.getByRole("link",{name:"Download PDF"});
    await link.waitFor({timeout:90000});
    const event=p.waitForEvent("download");
    await link.click();
    const pdf=join(temp,"download.pdf");
    await (await event).saveAs(pdf);
    const checker=spawnSync("python3",["-c",`
import fitz,sys
with fitz.open(sys.argv[1]) as d:
 assert len(d)==2
 assert d[0].search_for("Experience") and not d[0].search_for("Education")
 assert d[1].search_for("Education") and d[1].search_for("Synthetic degree.")
`,pdf],{encoding:"utf8"});
    assert.equal(checker.status,0,checker.stderr||String(checker.error));
    assert.deepEqual((await api("resume_preview",{id:saved.id,revision:saved.revision})).draft,exact.draft);
    console.log("Reviewed source section boundary survived saved revision, editor and actual PDF download.");
  } finally {rmSync(temp,{recursive:true,force:true});}
} finally {await b.close();}
