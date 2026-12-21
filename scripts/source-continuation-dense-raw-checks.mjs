import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
const base=new URL(process.env.BASE_URL);
assert.equal(base.hostname,"127.0.0.1");
const dir=process.env.DENSE_RAW_DIR;
assert(dir);
const source=join(dir,"reference.pdf");
const context=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const p=await context.newPage({acceptDownloads:true,viewport:{width:1440,height:1024}});
const api=async (key,body={})=>{
  const res=await fetch(new URL("/api/"+key,base),{method:"POST",headers:{Authorization:"Bearer dev",Origin:base.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
  assert(res.ok,await res.clone().text());return res.json();
};
try{
  await p.goto(new URL("/resumes",base).href);
  await p.getByRole("button",{name:"Import",exact:true}).click();
  const dialog=p.getByRole("dialog",{name:"Import resume"});
  await dialog.getByLabel("Extracted resume evidence or PDF, TeX, ZIP").setInputFiles(source);
  await dialog.getByText("0 sections",{exact:true}).waitFor();
  await dialog.getByText("Correct or omit extracted evidence",{exact:true}).click();
  const evidence=JSON.parse(await dialog.getByLabel("Evidence JSON").inputValue());
  const consume=dialog.getByRole("checkbox",{name:"Keep confirmed source continuation"});
  const eligible=await consume.count()===1;
  if(eligible){
    assert.equal(await consume.getAttribute("aria-checked"),"false");
    await consume.check();
  }
  await dialog.getByLabel("Draft name").fill("Dense raw synthetic only");
  await dialog.getByRole("checkbox",{name:/reviewed the candidate/i}).check();
  await dialog.getByRole("button",{name:"Create private draft"}).click();
  await dialog.waitFor({state:"hidden"});
  const d=(await api("workspace")).drafts.find(x=>x.name==="Dense raw synthetic only");
  assert(d);assert.equal(d.revision,1);
  const ref={id:d.id,revision:d.revision};
  const before=(await api("resume_preview",ref)).draft;
  const anchor=await api("draft_source_continuation_read",ref);
  assert.equal(!!anchor,eligible);
  const anchorRead = p.waitForResponse(r => r.url().endsWith("/api/draft_source_continuation_read") && r.status()===200);
  await p.goto(new URL("/resumes/"+d.id,base).href);
  await anchorRead;
  await p.getByText("Saved · Rev "+d.revision,{exact:true}).waitFor();
  const sheets=p.locator(".preview-frame .resume-sheet");
  await sheets.first().locator(".sheet-block").first().waitFor();
  if(eligible) await sheets.locator('[data-block-id="' + anchor.afterId + '"]').waitFor();
  const pageTexts=await sheets.allTextContents();
  await p.getByRole("button",{name:"Export PDF",exact:true}).click();
  const download=p.getByRole("link",{name:"Download PDF"});await download.waitFor({timeout:90000});
  const event=p.waitForEvent("download");await download.click();await (await event).saveAs(join(dir,"imported.pdf"));
  const after=(await api("resume_preview",ref)).draft;
  assert.equal(after.revision,d.revision);
  assert.deepEqual(after,before);
  writeFileSync(join(dir,"capture.json"),JSON.stringify({eligible,anchor,evidence,pageTexts,revision:d.revision,children:d.children},null,2));
  console.log("Dense raw capture:",JSON.stringify({eligible,anchor,pageCount:pageTexts.length,sourceRows:evidence.rows.length,revision:d.revision}));
}finally{await context.close();}
