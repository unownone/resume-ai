// Built runtime, guest draft only. Keep existing guest/review/export suite
// unchanged: this suite isolates the exact UI path reported by the owner.
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {join} from "node:path";
import {chromium} from "playwright-core";
import {assertCompactTemplateCards} from "./compact-template-card-assertions.mjs";
import {publishedTemplates} from "../packages/templates/published-catalog.ts";
import {editorPresetFamilies} from "../packages/templates/editor-presets.ts";
const origin=new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const screenshots=process.env.TEMPLATE_SCREENSHOT_DIR;
if(screenshots)mkdirSync(screenshots,{recursive:true});
const templates=publishedTemplates(),family=editorPresetFamilies(templates)[0],template=templates[0];
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:"light",reducedMotion:"reduce"});
 const blockedExternal=new Set();
 await context.route("**/*",route=>{const url=new URL(route.request().url());if(url.origin===origin.origin||["blob:","data:"].includes(url.protocol))return route.continue();blockedExternal.add(url.origin);return route.abort()});
 const page=await context.newPage(),writes=[],errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 // Only same-origin API/mutations count as application writes. The built
 // app may attempt existing analytics, but every external request is aborted
 // by the context route above before delivery.
 page.on("request",r=>{const u=new URL(r.url());if(u.origin===origin.origin&&(u.pathname.startsWith("/api/")||!["GET","HEAD"].includes(r.method())))writes.push(r.url())});
 await page.goto(new URL("/resumes/new?template="+template.slug,origin).href);
 await page.getByText("Guest draft",{exact:true}).waitFor({timeout:90000});
 const initialDraft=page.url();
 assert.match(new URL(initialDraft).pathname,/^\/resumes\/[a-f0-9-]+$/u);
 await page.locator(".resume-sheet").first().getByText(template.children[0].text,{exact:true}).waitFor({timeout:90000});
 await page.locator(".workspace-nav-rail").getByRole("button",{name:"Templates",exact:true}).click();
 await page.waitForURL("**/templates/");
 await page.locator(".destiny.shell .tpl-card").first().waitFor();
 for(const theme of ["light","dark"]){
   const actualDark=await page.locator(".destiny.shell").evaluate(el=>el.classList.contains("dark"));
   if(actualDark!==(theme==="dark"))await page.getByRole("button",{name:"Toggle color theme",exact:true}).click();
   assert.equal(await page.locator(".destiny.shell").evaluate(el=>el.classList.contains("dark")),theme==="dark");
   for(const width of [1440,390,320]){
     await page.setViewportSize({width,height:width===1440?1000:844});
     console.log("Embedded "+theme+" compact cards",await assertCompactTemplateCards(page));
     if(screenshots)await page.screenshot({timeout:90000,path:join(screenshots,"embedded-"+theme+"-"+width+".png")});
   }
 }
 await page.setViewportSize({width:1440,height:1000});
 const mainCard=page.getByRole("link",{name:"Open "+template.title+" template details",exact:true});
 const popupPromise=page.waitForEvent("popup");await mainCard.focus();await page.keyboard.press("Enter");const popup=await popupPromise;
 await popup.waitForURL("**/templates/"+template.slug+"/");await popup.getByRole("heading",{name:template.title,exact:true}).waitFor();await popup.close();
 assert.equal(new URL(page.url()).pathname,"/templates/","Detail tab must preserve the embedded guest workspace");
 await page.getByRole("link",{name:"My templates",exact:true}).click();
 await page.waitForURL("**/resumes/templates");
 const shelf=page.getByRole("region",{name:"My templates"});
 await shelf.getByText("Keep your templates in one place.",{exact:true}).waitFor();
 assert.equal(await shelf.getByRole("article").count(),0);
 assert.equal(await page.getByRole("button",{name:"New template",exact:true}).count(),0);
 await page.goBack();await page.waitForURL("**/templates/");await page.locator(".tpl-card").first().waitFor();
 await page.goForward();await shelf.getByText("Keep your templates in one place.",{exact:true}).waitFor();
 await page.goBack();await page.goBack();await page.waitForURL(initialDraft);
 await page.getByText("Guest draft",{exact:true}).waitFor();
 await page.locator(".resume-sheet").first().getByText(template.children[0].text,{exact:true}).waitFor();
 // Reopen gallery and choose a real existing editor preset.
 await page.locator(".workspace-nav-rail").getByRole("button",{name:"Templates",exact:true}).click();
 await page.getByRole("button",{name:"Editor presets",exact:true}).click();
 console.log("Embedded preset compact cards",await assertCompactTemplateCards(page,{presets:true}));
 const group=page.getByRole("button",{name:"Browse "+family.title+" variants",exact:true});
 await group.focus();await page.keyboard.press("Enter");
 const variants=page.getByRole("dialog",{name:family.title+" variants"});await variants.waitFor();
 assert.equal(await variants.locator(".tpl-variant-row").count(),family.variants.length);
 await page.keyboard.press("Escape");await variants.waitFor({state:"hidden"});
 const use=page.getByRole("link",{name:"Use template: "+family.title,exact:true});
 assert.equal(await use.getAttribute("href"),"/resumes/new?preset="+family.representativeId);
 await use.focus();await page.keyboard.press("Enter");
 const modal=page.getByRole("dialog",{name:"New draft"});await modal.waitFor();
 await modal.getByRole("textbox",{name:"Name",exact:true}).fill("Compact gallery fictional preset");
 await modal.getByRole("button",{name:"Create draft",exact:true}).click();
 await page.getByText("Guest draft",{exact:true}).waitFor();
 assert.notEqual(page.url(),initialDraft);
 // No guest private writes/network, and no persistence introduced by browsing.
 assert.deepEqual(writes,[]);
 assert.deepEqual(errors,[]);
 assert.deepEqual(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("resume-"))),[]);
 console.log("External origins blocked before delivery:",[...blockedExternal]);
 console.log("Embedded compact gallery: 1440/390/320 both themes, detail popup, private guest gate, back/forward memory and real preset clone passed.");
}finally{await browser.close()}
