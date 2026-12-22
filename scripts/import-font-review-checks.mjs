import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const origin=new URL(process.env.BASE_URL);assert(["localhost","127.0.0.1","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1024},acceptDownloads:true});
  page.on("pageerror",e=>console.error("Page error:",e.message));
  page.on("console",msg=>{if(msg.type()==="error"||msg.type()==="warning")console.error("Browser:",msg.text().slice(0,400))});
  const api=async(key,body)=>{
    const response=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
    const data=await response.json();assert(response.ok,JSON.stringify(data));return data;
  };
  let pdf;
  if(process.env.RESUME_FONT_SOURCE){
    // Optional independently compiled fictional source selected by the tester.
    pdf=readFileSync(process.env.RESUME_FONT_SOURCE);
  } else {
    const workspace=await api("workspace",{});
    const state=await api("draft_save",{name:"Fictional Source Faces",folderId:workspace.folders[0].id,design:workspace.templates[0].design,children:[
      {id:"a",type:"header",text:"Fictional Bold Face",typography:{font:"Inter",weight:700}},
      {id:"b",type:"paragraph",text:"Regular face evidence",typography:{font:"Inter",weight:400}},
      {id:"c",type:"paragraph",text:"Italic face evidence",typography:{font:"Inter",weight:400,italic:true}},
    ]});
    const draft=state.drafts.find(d=>d.name==="Fictional Source Faces");
    await page.goto(new URL("/resumes/"+draft.id,origin).href);
    await page.getByRole("button",{name:"Export",exact:true}).click();
    const sheet=page.getByRole("dialog",{name:"Export resume"});
    const received=page.waitForEvent("download");
    await sheet.getByRole("button",{name:"Download PDF",exact:true}).click();
    pdf=readFileSync(await (await received).path());
  }
  await page.goto(new URL("/resumes",origin).href);
  await page.getByRole("button",{name:"Import resume",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Import resume"});
  await dialog.getByLabel("Resume file").setInputFiles({name:"source-faces.pdf",mimeType:"application/pdf",buffer:pdf});
  await dialog.getByRole("button",{name:"Read and review"}).click();
  console.log("Read requested",page.url());
  const check=dialog.getByLabel(/Use exact-name bundled source faces/);
  try{await check.waitFor({timeout:40000});}catch(e){console.error("Review not visible",page.url(),await page.locator("body").innerText().then(s=>s.slice(0,4000)).catch(()=>"(body missing)"));throw e;}
  assert.equal(await check.isChecked(),false);
  const agree=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
  const create=dialog.getByRole("button",{name:"Create imported resume"});
  const visible=dialog.locator(".resume-sheet [data-block-id]").first();
  await visible.waitFor();
  const css=()=>visible.evaluate(el=>({font:getComputedStyle(el).fontFamily,weight:getComputedStyle(el).fontWeight}));
  const before=await css();
  await agree.check();await check.check();assert.equal(await create.isDisabled(),true);
  const after=await css();assert.match(after.font,/Inter/);assert.equal(after.weight,"700");
  await check.uncheck();assert.deepEqual(await css(),before);assert.equal(await create.isDisabled(),true);
  await check.check();assert.deepEqual(await css(),after);
  if(process.env.RESUME_FONT_JOIN_EXPECTED){
    // Independently authored fixture treatment: approve each suggested pair
    // via the real review controls, not by mutating a staged document.
    const label=dialog.locator('label[for="preserve-import-fonts"]');
    const initial=Number((await label.innerText()).match(/(\d+) rows/)[1]);
    await dialog.getByRole("button",{name:/Review source line wraps/}).click();
    let joins=0;
    const join=dialog.getByRole("button",{name:"Join source lines",exact:true});
    while(await join.count()){
      assert(joins<120,"Bound reviewed join count");
      await join.first().click();joins++;
      assert.equal(await check.isChecked(),false,"Joining must reset face consent");
    }
    assert(joins>0);
    const remaining=Number((await label.innerText()).match(/(\d+) rows/)[1]);
    assert.equal(remaining,Number(process.env.RESUME_FONT_JOIN_EXPECTED));
    console.log(JSON.stringify({initial,joins,remaining}));
    await check.check();
  }
  await agree.check();await create.click();await dialog.waitFor({state:"hidden",timeout:60000});
  await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
  const id=new URL(page.url()).pathname.split("/").at(-1);
  const {draft}=await api("resume_preview",{id,revision:1});
  assert(draft);
  assert.equal(draft.children[0].typography.font,"Inter");assert.equal(draft.children[0].typography.weight,700);
  assert(draft.children.some(n=>n.typography?.font==="Inter"&&n.typography?.weight===400&&n.typography?.italic===true));
  assert(draft.children.some(n=>n.typography?.font==="Inter"&&n.typography?.weight===400&&n.typography?.italic===false));
  assert.notEqual(draft.design.font,"Inter","Do not override draft font globally");
  await page.getByRole("button",{name:"Export",exact:true}).click();
  const exported=page.getByRole("dialog",{name:"Export resume"});
  const native=page.waitForEvent("download");
  await exported.getByRole("button",{name:"Download PDF",exact:true}).click();
  const names=execFileSync("pdffonts",[await(await native).path()],{encoding:"utf8"});
  assert.match(names,/Inter-Bold/);assert.match(names,/Inter-Regular/);assert.match(names,/Inter-Italic/);
  console.log(JSON.stringify({before,after,rows:draft.children.length,persisted:draft.children.filter(n=>n.typography?.font==="Inter").length,faces:[...new Set(draft.children.map(n=>JSON.stringify(n.typography)))],exportedNativeFonts:names}));
}finally{await browser.close();}
