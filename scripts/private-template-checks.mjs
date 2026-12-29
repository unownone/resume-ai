// Synthetic owner-only local workspace. Verify account CRUD, public/private
// transition, immutable preset routes, and no private leakage into public HTML.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import {join} from "node:path";
const screenshots=process.env.TEMPLATE_SCREENSHOT_DIR;
if(screenshots)mkdirSync(screenshots,{recursive:true});
import { presets } from "../server/seed.ts";
const origin=new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const api=async(key,body={})=>{const r=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;};
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},colorScheme:"dark",reducedMotion:"reduce"});
 const failures=[];page.on("pageerror",e=>failures.push(e.message));
 await page.route("**/*",r=>{const url=new URL(r.request().url());return url.origin===origin.origin||["data:","blob:"].includes(url.protocol)?r.continue():r.abort();});
 await page.goto(new URL("/resumes/templates",origin).href);
 const shelf=page.getByRole("region",{name:"My templates"});
 await shelf.getByText("No saved templates yet.",{exact:true}).waitFor();
 await page.locator(".workspace-header").getByRole("button",{name:"Templates",exact:true}).waitFor();
 await page.getByRole("button",{name:"New resume",exact:true}).waitFor();
 assert.equal((await api("workspace")).templates.length,presets.length);
 await page.getByRole("button",{name:"New template",exact:true}).click();
 let dialog=page.getByRole("dialog",{name:"Save template"});
 await dialog.getByRole("textbox",{name:"Name",exact:true}).fill("Fictional private shelf design");
 await dialog.getByRole("button",{name:"Save template",exact:true}).click();
 let card=shelf.getByRole("article").filter({hasText:"Fictional private shelf design"});await card.waitFor();
 let saved=(await api("workspace")).templates.find(t=>t.name==="Fictional private shelf design");assert(saved);
 assert.equal(await shelf.getByRole("article").count(),1);
 const privateHtml=await page.request.get(new URL("/resumes/templates",origin).href);assert.equal(privateHtml.headers()["cache-control"],"no-store");assert.equal(privateHtml.headers()["x-robots-tag"],"noindex");assert(!(await privateHtml.text()).includes(saved.name));
 const publicHtml=await page.request.get(new URL("/templates/",origin).href);assert.equal(publicHtml.status(),200);assert(!(await publicHtml.text()).includes(saved.name));
 for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:900});
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   const brand=page.locator(".workspace-home-brand");assert(await brand.isVisible(),"Template chrome brand visible at "+width);
   if(screenshots){await page.getByText("Saved",{exact:true}).waitFor({state:"hidden"});await page.screenshot({timeout:90000,path:join(screenshots,"private-"+width+".png")});}
   for(const locator of [shelf,card]){const rect=await locator.boundingBox();assert(rect&&rect.x>=-1&&rect.x+rect.width<=width+1,`private shelf overflow at ${width}`);}
 }
 await page.setViewportSize({width:1440,height:900});
 const search=shelf.getByRole("searchbox",{name:"Search my templates"});await search.fill("no such template");await shelf.getByText("No matching templates.",{exact:true}).waitFor();await shelf.getByRole("button",{name:"Clear search"}).click();await card.waitFor();
 await card.getByRole("button",{name:"Edit",exact:true}).click();dialog=page.getByRole("dialog",{name:"Save template"});await dialog.getByRole("textbox",{name:"Name",exact:true}).fill("Renamed private shelf design");await dialog.getByRole("button",{name:"Save template",exact:true}).click();
 card=shelf.getByRole("article").filter({hasText:"Renamed private shelf design"});await card.waitFor();const edited=(await api("workspace")).templates.find(t=>t.id===saved.id);assert.equal(edited.name,"Renamed private shelf design");
 await card.getByRole("button",{name:"Use template",exact:true}).click();dialog=page.getByRole("dialog",{name:"New draft"});await dialog.getByRole("textbox",{name:"Name",exact:true}).fill("Fictional resume from template");await dialog.getByRole("button",{name:"Create draft",exact:true}).click();await page.getByText("Saved · Rev 1",{exact:true}).waitFor();
 const created=(await api("workspace")).drafts.find(d=>d.name==="Fictional resume from template");assert(created);assert.deepEqual(created.design,edited.design);
 await page.getByRole("button",{name:"Templates",exact:true}).click();await page.waitForURL(/\/templates\/$/u);await page.getByRole("link",{name:"My templates",exact:true}).click();await card.waitFor();
 await card.getByRole("button",{name:"Options for Renamed private shelf design",exact:true}).click();await page.getByRole("menuitem",{name:"Delete template",exact:true}).click();dialog=page.getByRole("dialog",{name:"Delete template"});await dialog.getByRole("button",{name:"Confirm deletion",exact:true}).click();await shelf.getByText("No saved templates yet.",{exact:true}).waitFor();assert(!(await api("workspace")).templates.some(t=>t.id===saved.id));assert((await api("workspace")).drafts.some(d=>d.id===created.id));
 // A signed-in preset route must not use any account-modified preset or auto-save.
 const preset=presets.find(t=>t.id==="preset-ats-friendly")??presets.find(t=>t.id.startsWith("preset-"));assert(preset);
 const before=(await api("workspace")).drafts.length;
 await api("template_save",{id:preset.id,name:"Owner-modified preset",design:{...preset.design,color:"#123456"}});
 await page.goto(new URL("/resumes/new?preset="+encodeURIComponent(preset.id),origin).href);dialog=page.getByRole("dialog",{name:"New draft"});await dialog.getByRole("button",{name:preset.name,exact:true,pressed:true}).waitFor();assert.equal((await api("workspace")).drafts.length,before);
 await dialog.getByRole("textbox",{name:"Name",exact:true}).fill("Fictional preset route draft");await dialog.getByRole("button",{name:"Create draft",exact:true}).click();await page.getByText("Saved · Rev 1",{exact:true}).waitFor();assert.deepEqual((await api("workspace")).drafts.find(d=>d.name==="Fictional preset route draft").design,preset.design);
 assert.equal((await api("workspace")).templates.find(t=>t.id===preset.id).name,"Owner-modified preset");
 await page.goto(new URL("/?settings=appearance",origin).href);await page.getByRole("dialog",{name:"Settings"}).waitFor();assert(!new URL(page.url()).searchParams.has("settings"));
 assert.deepEqual(failures,[]);
 console.log("Private template account create/edit/use/delete, owner no-store SSR, in-app Explore, exact preset and Settings routes, 1440/390/320 bounds passed.");
}finally{await browser.close();}
