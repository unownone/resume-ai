import assert from "node:assert/strict";
import { chromium,devices } from "playwright-core";
import { readFileSync,mkdtempSync,rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const origin=new URL(process.env.BASE_URL||"http://127.0.0.1:5253");
assert(["localhost","127.0.0.1","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const dir=mkdtempSync(join(tmpdir(),"transfer-workflow-"));
try{
 const page=await browser.newPage({...devices["iPhone 13"],defaultBrowserType:undefined,acceptDownloads:true});
 const api=async(key,body)=>{const res=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await res.json();assert(res.ok,JSON.stringify(data));return data};
 // The Vite legacy home opens a seeded editor; the actual dashboard route is /resumes.
 await page.goto(new URL("/resumes",origin).href);
 await page.getByRole("button",{name:"Import resume",exact:true}).waitFor();
 await page.getByRole("button",{name:"New resume",exact:true}).waitFor();
 const workspace=await api("workspace",{});
 const state=await api("draft_save",{name:"Synthetic transfer test",folderId:workspace.folders[0].id,design:workspace.templates[0].design,children:[{id:"a",type:"header",text:"Avery Synthetic"},{id:"b",type:"section",text:"Experience",children:[{id:"c",type:"paragraph",text:"Fixture text"}]},{id:"d",type:"section",text:"Education",pageBreakBefore:true,children:[{id:"e",type:"paragraph",text:"Second page"}]}]});
 const draft=state.drafts.find(d=>d.name==="Synthetic transfer test");
 await page.goto(new URL("/resumes/"+draft.id,origin).href);
 await page.getByRole("button",{name:"Export",exact:true}).click();
 const sheet=page.getByRole("dialog",{name:"Export resume"});
 await sheet.waitFor();
 // Portal must inherit Destiny tokens, typography and fixed positioning, not browser defaults.
 const layout=await sheet.evaluate(el=>({theme:!!el.closest(".destiny.shell"),position:getComputedStyle(el).position,display:getComputedStyle(el).display,font:getComputedStyle(el).fontFamily,rect:el.getBoundingClientRect().toJSON(),viewport:{width:innerWidth,height:innerHeight}}));
 assert.equal(layout.theme,true,"Export must remain inside the Destiny portal scope");
 assert.equal(layout.position,"fixed");assert.equal(layout.display,"flex");
 assert.match(layout.font,/Space Grotesk|Instrument Sans|Inter/i);
 assert.ok(layout.rect.width<=layout.viewport.width+1&&layout.rect.height<=layout.viewport.height+1,"Export sheet fits the mobile viewport");
 const cards=await sheet.locator(".resume-export-format").evaluateAll(rows=>rows.map(r=>({display:getComputedStyle(r).display,height:r.getBoundingClientRect().height,radio:r.querySelector("[role=radio]").getBoundingClientRect().toJSON()})));
 assert.equal(cards.length,3);for(const card of cards){assert.equal(card.display,"flex");assert.ok(card.height<90&&card.radio.width<=22&&card.radio.height<=22,"Compact horizontal format row");}
 assert.equal(await page.getByRole("button",{name:"Export options",exact:true}).count(),0);
 assert.equal(await sheet.getByRole("radio").count(),3);
 const pdf=page.waitForEvent("download");
 await sheet.getByRole("button",{name:"Download PDF",exact:true}).click();
 const dest=join(dir,"resume.pdf");await(await pdf).saveAs(dest);
 assert.equal(readFileSync(dest).subarray(0,5).toString(),"%PDF-");
 assert.equal(await sheet.getByRole("link",{name:"Download again"}).count(),1);
 await sheet.getByRole("radio",{name:"Word (.docx)",exact:false}).check();
 await sheet.getByText("Word compatibility",{exact:true}).waitFor();
 await sheet.getByText(/Word uses native text flow/).waitFor();
 const docx=page.waitForEvent("download");await sheet.getByRole("button",{name:"Download DOCX"}).click();
 const docxPath=join(dir,"resume.docx");await(await docx).saveAs(docxPath);
 assert.equal(readFileSync(docxPath).readUInt32LE(0),0x04034b50);
 await sheet.getByRole("radio",{name:"LaTeX (.zip)",exact:false}).check();
 const zip=page.waitForEvent("download");await sheet.getByRole("button",{name:"Download ZIP"}).click();
 const zipPath=join(dir,"resume.zip");await(await zip).saveAs(zipPath);
 assert.equal(readFileSync(zipPath).readUInt32LE(0),0x04034b50);
 await sheet.locator("[data-slot=sheet-footer]").getByRole("button",{name:"Close",exact:true}).click();
 const edited=page.locator(".edit-field textarea:visible, .edit-field input[type=text]:visible").first();
 await edited.fill("Avery Updated");
 await page.getByRole("button",{name:"Export",exact:true}).click();
 await sheet.getByText("Save your changes before exporting.",{exact:false}).waitFor();
 assert.equal(await sheet.getByRole("button",{name:"Download PDF",exact:true}).count(),0);
 await sheet.getByRole("button",{name:"Save & continue"}).click();
 await sheet.getByText("Saved revision "+(draft.revision+1),{exact:false}).waitFor();
 const status=await api("private_pdf_status",{id:draft.id,revision:draft.revision+1});
 assert.equal(status.revision,draft.revision+1);
 assert.equal(await api("private_pdf_get",{id:draft.id,revision:draft.revision}),null);
 await page.reload();
 for(const width of [320,390]){
   await page.setViewportSize({width,height:844});
   const trigger=page.getByRole("button",{name:"Export",exact:true});await trigger.waitFor();
   assert.ok((await trigger.boundingBox()).width>=44,"Mobile export tap target");
   assert.ok((await page.locator(".top .name").boundingBox()).width>=36,"Saved resume title remains visible");
 }
 await page.getByRole("button",{name:"Export",exact:true}).click();
 await sheet.getByRole("button",{name:"Copy link"}).waitFor();
 console.log("Transfer workflow: single entry, three real downloads, dirty save guard, immutable hosted owner copy.");
}finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
