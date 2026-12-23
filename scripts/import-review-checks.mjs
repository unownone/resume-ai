import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin=new URL(process.env.BASE_URL||"http://127.0.0.1:5271");
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const row=(sourceId,kind,text,extra={})=>({sourceId,kind,page:1,runs:[{text}],...extra});
const evidence={format:"pdf",rows:[
 row("name","header","Avery Synthetic"),
 row("work","experience-heading","Work Experience",{observedFont:"Unverified Source Font"}),
 row("employer","employer","Fictional Studio",{runs:[{text:"Fictional Studio",link:{href:"https://example.test/ambiguous",evidence:"ambiguous"}}]}),
 row("role","role","Engineer",{date:{text:"2021–2024",basis:"ambiguous"}}),
 row("bullet","bullet","Evidence line"),
 row("omit","bullet","Do not include this fictional line"),
 row("education","heading","Education"),
]};
const upload=(name,data=evidence)=>({name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
async function api(key,body){
 const res=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const data=await res.json();assert(res.ok,JSON.stringify(data));return data;
}
try{
 const page=await browser.newPage({viewport:{width:1440,height:1024}});
 await page.addInitScript(()=>{
   const text=File.prototype.text;
   File.prototype.text=async function(){if(this.name.startsWith("slow"))await new Promise(resolve=>setTimeout(resolve,800));return text.call(this);};
 });
 const calls=[], requests=[];
 page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.startsWith("/api/")){calls.push(new URL(r.url()).pathname);requests.push({path:new URL(r.url()).pathname,body:r.postDataJSON()})}});
 await page.goto(origin.href);
 const importTrigger=()=>page.getByRole("button",{name:"Import resume",exact:true}).filter({visible:true});
 const openImport=async()=>{await importTrigger().click();const dialog=page.getByRole("dialog",{name:"Import resume"});await dialog.waitFor();return dialog};
 let dialog=await openImport();
 await dialog.getByLabel("Resume file").setInputFiles(upload("slow-cancel.json"));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
 await dialog.waitFor({state:"hidden"});
 dialog=await openImport();
 await dialog.getByLabel("Resume file").setInputFiles(upload("reviewed-import.json"));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await dialog.getByText("Unverified Source Font",{exact:true}).waitFor();
 await dialog.getByText("https://example.test/ambiguous",{exact:true}).waitFor();
 const modal=await dialog.boundingBox();assert(modal&&modal.width>=850&&modal.width<=1440&&modal.height<=1024,"desktop review modal must be usable without overflow");
 if(process.env.ISSUE21_SCREENSHOT_DIR)await page.screenshot({path:process.env.ISSUE21_SCREENSHOT_DIR+"/review-desktop.png"});
 assert.equal(await dialog.getByLabel("Resume name").inputValue(),"reviewed-import");
 await dialog.getByRole("button",{name:"Zoom in",exact:true}).click();
 await dialog.getByRole("button",{name:"Review source grouping (7 rows)"}).click();
 await dialog.getByRole("button",{name:"Move row up",exact:true}).last().click();
 await dialog.getByRole("button",{name:"Reset source corrections",exact:true}).click();
 const grouping=dialog.getByRole("button",{name:"Review source grouping (7 rows)"});
 if((await grouping.getAttribute("aria-expanded"))!=="true")await grouping.click();
 assert.equal(await dialog.getByRole("button",{name:"Create imported resume"}).isDisabled(),true);
 const omissionField=dialog.locator("[data-slot=field]").filter({hasText:"Do not include this fictional line"});
 await omissionField.getByRole("button",{name:"Omit this source row"}).click();
 await dialog.getByRole("button",{name:"Review source grouping (6 rows)"}).waitFor();
 await dialog.getByText("Explicit source grouping and omissions",{exact:false}).waitFor();
 assert.equal(await dialog.locator(".resume-sheet").getByText("Do not include this fictional line",{exact:true}).count(),0);
 await dialog.locator(".resume-sheet").getByText("Evidence line",{exact:true}).waitFor();
 await dialog.getByLabel("Verified source URL").fill("https://example.test/corrected?a=1&b=2");
 await dialog.getByRole("button",{name:"Use verified URL"}).click();
 await dialog.getByText("https://example.test/corrected?a=1&b=2",{exact:true}).waitFor();
 await dialog.getByRole("button",{name:"Confirm separate source date"}).click();
 await dialog.getByText("Separate role date: 2021–2024",{exact:true}).waitFor();
 await dialog.getByLabel("Font for editable draft").selectOption("Inter");
 await dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations").check();
 assert.equal(calls.filter(x=>x==="/api/draft_save").length,0,"staging and correction never write");
 await page.route("**/api/draft_save",route=>route.fulfill({status:400,contentType:"application/json",body:JSON.stringify({error:"Synthetic write failure"})}));
 await dialog.getByRole("button",{name:"Create imported resume"}).click();
 await dialog.getByText(/Synthetic write failure/).waitFor();
 assert.equal(await dialog.getByLabel("Resume name").inputValue(),"reviewed-import");
 assert.equal(await dialog.getByText("Separate role date: 2021–2024",{exact:true}).count(),1);
 await page.unroute("**/api/draft_save");
 await dialog.getByRole("button",{name:"Create imported resume"}).click();
 await dialog.waitFor({state:"hidden",timeout:60000});
 await page.getByText("Imported revision 1 · content and preview verified.",{exact:true}).waitFor();
 await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
 let saved=(await api("workspace",{})).drafts.find(d=>d.name==="reviewed-import");
 assert(saved&&saved.revision===1);
 assert.equal(saved.children[1].children[0].richText[0].href,"https://example.test/corrected?a=1&b=2");
 assert.equal(saved.children[1].children[0].children[0].dates,"2021–2024");
 assert(calls.includes("/api/draft_verify"));assert(calls.includes("/api/resume_preview"));
 const verifyReq=requests.filter(r=>r.path==="/api/draft_verify").at(-1).body;
 assert.equal(verifyReq.id,saved.id);assert.equal(verifyReq.revision,1);
 assert.deepEqual(verifyReq.expected,saved.children);
 const previewReq=requests.filter(r=>r.path==="/api/resume_preview").find(r=>r.body.id===saved.id&&r.body.revision===1);
 assert(previewReq,"browser preview must explicitly reference the saved revision");
 assert.equal(saved.publishedRevision??null,null);assert.equal(saved.slug??null,null);
 assert(!JSON.stringify(saved.children).includes("Do not include this fictional line"));
 await page.waitForTimeout(800);
 assert.equal((await api("workspace",{})).drafts.filter(d=>d.name==="reviewed-import").length,1,"late cancelled file did not stage or save");
 // Editor guard: unsaved local changes prohibit initiating either kind of import.
 const editorHeader=page.locator("#field-import-row-1");
 await editorHeader.fill("Avery Unsaved Edit");
 assert(await importTrigger().isDisabled(),"dirty editor must block import");
 assert.equal((await api("workspace",{})).drafts.find(d=>d.id===saved.id).children[0].text,"Avery Synthetic");
 await page.getByRole("button",{name:"Discard edits",exact:true}).click();
 assert(await importTrigger().isEnabled());
 await page.reload();
 // A locked draft cannot be replaced, though creating a new private draft is safe.
 for (const mode of ["template","resume"]) {
   await api("draft_lock",{id:saved.id,revision:saved.revision,mode});
   await page.reload();await importTrigger().waitFor();
   dialog=await openImport();
   await dialog.getByLabel("Resume file").setInputFiles(upload("locked-new.json",{format:"other",rows:[row("fresh","header","Avery New")]}));
   await dialog.getByRole("button",{name:"Read and review"}).click();
   const destination=dialog.getByLabel("Import destination");
   await destination.waitFor();
   assert.equal(await destination.inputValue(),"new");
   assert(await destination.locator('option[value="replace"]').isDisabled(),"locked resume may not be replaced");
   await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
   saved=(await api("workspace",{})).drafts.find(d=>d.id===saved.id);
   await api("draft_lock",{id:saved.id,revision:saved.revision,mode:"unlocked"});
   saved=(await api("workspace",{})).drafts.find(d=>d.id===saved.id);
   await page.reload();
 }
 const priorRevision=saved.revision;
 // A replacement must be explicit and tied to the revision reviewed.
 dialog=await openImport();
 const replacement={format:"other",rows:[row("new","header","Avery Changed"),row("school","heading","Education")]};
 await dialog.getByLabel("Resume file").setInputFiles(upload("replacement.json",replacement));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await dialog.getByLabel("Import destination").waitFor();
 assert.equal(await dialog.getByLabel("Import destination").inputValue(),"new");
 await dialog.getByLabel("Import destination").selectOption("replace");
 assert(await dialog.getByRole("button",{name:"Replace saved resume"}).isDisabled());
 await dialog.getByLabel(/I confirm replacing the saved resume/).check();
 {const consent=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");if(await consent.count())await consent.check();}
 // Bump the revision in another client while the stale review is open.
 await api("draft_save",{id:saved.id,revision:saved.revision,name:saved.name,folderId:saved.folderId,children:saved.children,design:saved.design});
 await dialog.getByRole("button",{name:"Replace saved resume"}).click();
 await dialog.getByText(/revision|current/i).first().waitFor();
 await dialog.getByText("Could not continue",{exact:false}).waitFor({timeout:10000});
 await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
 await dialog.waitFor({state:"hidden"});
 await page.reload();
 saved=(await api("workspace",{})).drafts.find(d=>d.id===saved.id);
 assert.equal(saved.revision,priorRevision+1);assert.equal(saved.children[0].text,"Avery Synthetic");
 dialog=await openImport();
 await dialog.getByLabel("Resume file").setInputFiles(upload("replacement.json",replacement));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await dialog.getByLabel("Import destination").selectOption("replace");
 await dialog.getByLabel(/I confirm replacing the saved resume/).check();
 {const consent=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");if(await consent.count())await consent.check();}
 await dialog.getByRole("button",{name:"Replace saved resume"}).click();
 await dialog.waitFor({state:"hidden",timeout:60000});
 assert.equal((await api("workspace",{})).drafts.find(d=>d.id===saved.id).children[0].text,"Avery Changed");
 await page.getByRole("button",{name:"Undo",exact:true}).click();
 await page.locator(".resume-sheet").first().getByText("Avery Synthetic",{exact:true}).waitFor();
 // Save the verified undo, since the editor preserves dirty edits across reload.
 await page.getByRole("button",{name:"Save draft",exact:true}).click();
 await page.getByText("Saved · Rev "+(priorRevision+3),{exact:true}).waitFor();
 const undone=(await api("workspace",{})).drafts.find(d=>d.id===saved.id);
 assert.equal(undone.revision,priorRevision+3);assert.equal(undone.children[0].text,"Avery Synthetic");
 // A transport failure after a committed write is not safe to retry.
 dialog=await openImport();
 await dialog.getByLabel("Resume file").setInputFiles(upload("uncertain-transport.json",replacement));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations").check();
 let committedWrites=0;
 await page.route("**/api/draft_save",async route=>{
   const committed=await route.fetch();assert(committed.ok());committedWrites++;
   await route.fulfill({status:500,contentType:"application/json",body:JSON.stringify({error:"Synthetic lost acknowledgement"})});
 });
 await dialog.getByRole("button",{name:"Create imported resume"}).click();
 await dialog.getByText(/Import outcome could not be confirmed/).waitFor();
 assert(await dialog.getByRole("button",{name:"Create imported resume"}).isDisabled());
 await dialog.getByText("Cannot continue",{exact:true}).waitFor();
 assert.equal(await dialog.locator("#import-resume-name").inputValue(),"uncertain-transport");
 assert.equal(committedWrites,1);
 await dialog.getByRole("button",{name:"Close and inspect workspace"}).click();
 await dialog.waitFor({state:"hidden"});await page.unroute("**/api/draft_save");
 assert.equal((await api("workspace",{})).drafts.filter(d=>d.name==="uncertain-transport").length,1);
 console.log("Desktop import review: cancel late reads, omission, exact revision verify and preview, retry, dirty/locked protections, explicit CAS replacement, undo.");
 await page.close();
}finally{await browser.close();}
