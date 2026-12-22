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
 const calls=[];
 page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.startsWith("/api/"))calls.push(new URL(r.url()).pathname)});
 await page.goto(origin.href);
 const openImport=async()=>{await page.getByRole("button",{name:"Import resume",exact:true}).click();const dialog=page.getByRole("dialog",{name:"Import resume"});await dialog.waitFor();return dialog};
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
 assert.equal(await dialog.getByLabel("Resume name").inputValue(),"reviewed-import");
 await dialog.getByRole("button",{name:"Zoom in",exact:true}).click();
 await dialog.getByRole("button",{name:"Review source grouping (6 rows)"}).click();
 await dialog.getByRole("button",{name:"Move row up",exact:true}).last().click();
 await dialog.getByRole("button",{name:"Reset source corrections",exact:true}).click();
 await dialog.getByRole("button",{name:"Review source grouping (6 rows)"}).click();
 assert.equal(await dialog.getByRole("button",{name:"Create imported resume"}).isDisabled(),true);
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
 await page.waitForTimeout(800);
 assert.equal((await api("workspace",{})).drafts.filter(d=>d.name==="reviewed-import").length,1,"late cancelled file did not stage or save");
 // A replacement must be explicit and tied to the revision reviewed.
 dialog=await openImport();
 const replacement={format:"other",rows:[row("new","header","Avery Changed"),row("school","heading","Education")]};
 await dialog.getByLabel("Resume file").setInputFiles(upload("replacement.json",replacement));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await dialog.getByLabel("Import destination").selectOption("replace");
 assert(await dialog.getByRole("button",{name:"Replace saved resume"}).isDisabled());
 await dialog.getByLabel(/I confirm replacing the saved resume/).check();
 // Bump the revision in another client while the stale review is open.
 await api("draft_save",{id:saved.id,revision:saved.revision,name:saved.name,folderId:saved.folderId,children:saved.children,design:saved.design});
 await dialog.getByRole("button",{name:"Replace saved resume"}).click();
 await dialog.getByText(/revision|current/i).first().waitFor();
 await dialog.getByText("Could not continue",{exact:false}).waitFor({timeout:10000});
 await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
 await dialog.waitFor({state:"hidden"});
 await page.reload();
 saved=(await api("workspace",{})).drafts.find(d=>d.id===saved.id);
 assert.equal(saved.revision,2);assert.equal(saved.children[0].text,"Avery Synthetic");
 dialog=await openImport();
 await dialog.getByLabel("Resume file").setInputFiles(upload("replacement.json",replacement));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await dialog.getByLabel("Import destination").selectOption("replace");
 await dialog.getByLabel(/I confirm replacing the saved resume/).check();
 await dialog.getByRole("button",{name:"Replace saved resume"}).click();
 await dialog.waitFor({state:"hidden",timeout:60000});
 assert.equal((await api("workspace",{})).drafts.find(d=>d.id===saved.id).children[0].text,"Avery Changed");
 await page.getByRole("button",{name:"Undo",exact:true}).click();
 await page.locator(".resume-sheet").first().getByText("Avery Synthetic",{exact:true}).waitFor();
 console.log("Import review: cancelled late read, exact source correction, failed save retry, revision verification, explicit CAS replacement and undo.");
}finally{await browser.close();}
