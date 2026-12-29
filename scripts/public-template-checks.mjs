// Built production asset route (no fixture auth, no account writes).
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdirSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {chromium} from "playwright-core";
import {publishedTemplates} from "../packages/templates/published-catalog.ts";
import {filterPublicTemplates} from "../packages/templates/public-catalog.ts";
const origin=new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const templates=publishedTemplates();
assert(templates.length>0,"Release must have at least one independently verified public template");
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
const screenDir=process.env.TEMPLATE_SCREENSHOT_DIR;
if(screenDir)mkdirSync(screenDir,{recursive:true});
const url=p=>new URL(p,origin).href;
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const t=templates[0];
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true,reducedMotion:"reduce"});
 await context.route("**/*",route=>{const u=new URL(route.request().url());return u.origin===origin.origin||["blob:","data:"].includes(u.protocol)?route.continue():route.abort();});
 const page=await context.newPage(),errors=[],writes=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.on("request",r=>{if(!["GET","HEAD"].includes(r.method())||new URL(r.url()).pathname.startsWith("/api/"))writes.push(r.url());});
 const canonical=await page.request.get(url("/templates"),{maxRedirects:0});
 assert.equal(canonical.status(),308);
 const html=await page.request.get(url("/templates/"));
 assert.equal(html.status(),200);
 assert.match(await html.text(),/<h1>Find a resume that fits\.<\/h1>/u,"Public index should render content without JS");
 assert.match(await html.text(),/rel="canonical" href="https:\/\/resumes\.ikr\.one\/templates\/"/u);
 const missing=await page.request.get(url("/templates/missing-template/"));assert.equal(missing.status(),404);
 assert.match(missing.headers()["x-robots-tag"],/noindex/u);
 const sitemap=await page.request.get(url("/sitemap.xml"));
 assert((await sitemap.text()).includes("https://resumes.ikr.one/templates/"));
 for(const p of templates){
   const detail=await page.request.get(url("/templates/"+p.slug+"/"));assert.equal(detail.status(),200);
   assert((await detail.text()).includes(p.title));
   for(const variant of Object.values(p.variants)){
    const resp=await page.request.get(url(variant.url));assert.equal(resp.status(),200);
    assert.equal(resp.headers()["content-type"],variant.mime);assert.match(resp.headers()["content-disposition"],/attachment/u);
    assert.match(resp.headers()["cache-control"],/immutable/u);
    assert.equal(hash(await resp.body()),variant.sha256,"Exact immutable artifact bytes");
    const head=await page.request.head(url(variant.url));assert.equal(head.status(),200);
    assert.equal(Number(head.headers()["content-length"]),variant.bytes);
   }
   for(const image of p.preview){const r=await page.request.get(url(image.url));assert.equal(hash(await r.body()),image.sha256);}
 }
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:width===1440?1000:844});
  await page.goto(url("/templates/"),{waitUntil:"domcontentloaded",timeout:90000});
  await page.locator(".tpl-card").first().waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll(".tpl-thumbnail")].filter(i=>i.getBoundingClientRect().top<innerHeight).every(i=>i.complete&&i.naturalWidth>0));
  assert.equal(await page.locator(".tpl-card").count(),templates.length);
  if(screenDir)await page.screenshot({path:join(screenDir,"gallery-"+width+".png")});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth&&document.documentElement.scrollWidth<=innerWidth),"No horizontal overflow");
  const search=page.getByRole("searchbox",{name:"Search templates"});
  await search.fill(t.title);
  await page.waitForFunction(count=>document.querySelectorAll(".tpl-card").length===count,filterPublicTemplates(templates,t.title,[]).length);
  await search.fill("not-a-real-template-zzzz");
  await page.getByText("No templates found",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Clear search and filters",exact:true}).click();
  if(width<650){
    await page.getByRole("button",{name:"Filters",exact:true}).click();
    const sheet=page.getByRole("dialog",{name:"Filter templates"});
    await sheet.waitFor();await sheet.getByText(t.types[0],{exact:true}).click();
    const filtered=filterPublicTemplates(templates,"",[t.types[0]]).length;
    await sheet.getByRole("button",{name:"Show "+filtered+(filtered===1?" template":" templates")}).click();
    await page.locator(".tpl-chips").waitFor();
    assert.equal(await page.locator(".tpl-card").count(),filtered);
    await page.getByRole("button",{name:"Remove "+t.types[0]+" filter",exact:true}).click();
  }
  await page.getByRole("link",{name:"Preview "+t.title,exact:true}).click();
  await page.waitForURL("**/templates/"+t.slug+"/");await page.getByRole("heading",{name:t.title,exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector(".tpl-detail-paper")?.complete&&document.querySelector(".tpl-detail-paper")?.naturalWidth>0);
  if(screenDir)await page.screenshot({path:join(screenDir,"detail-"+width+".png"),fullPage:width!==1440});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth&&document.documentElement.scrollWidth<=innerWidth),"No horizontal overflow");
  const pdf=page.getByRole("link",{name:"Download PDF"});
  const saved=page.waitForEvent("download");await pdf.click();const download=await saved;
  assert.equal(download.suggestedFilename(),t.variants.pdf.filename);
  assert.equal(hash(readFileSync(await download.path())),t.variants.pdf.sha256);
  if(t.variants.docx){
    const saved=page.waitForEvent("download");await page.getByRole("link",{name:/Download Word/}).click();const d=await saved;
    assert.equal(hash(readFileSync(await d.path())),t.variants.docx.sha256);
  }
  const zip=t.variants.zip||t.variants["zip-fonts"]||t.variants["zip-assets"]||t.variants["zip-fonts-assets"];
  if(zip||t.variants.tex){
    await page.getByRole("button",{name:/LaTeX/}).click();
    const sheet=page.getByRole("dialog",{name:"Download LaTeX"});await sheet.waitFor();
    if(screenDir)await page.screenshot({path:join(screenDir,"latex-"+width+".png")});
    const saved=page.waitForEvent("download");await sheet.getByRole("link",{name:/Download (ZIP|\.tex)/}).click();const d=await saved;
    assert.equal(hash(readFileSync(await d.path())),(zip||t.variants.tex).sha256);
    await page.keyboard.press("Escape");await sheet.waitFor({state:"hidden"});
  }
 }
 assert.deepEqual(writes,[],"Public search, preview and downloads must never touch API or mutate anything");
 assert.deepEqual(errors,[]);
 // Explicitly opening a template creates only a local guest draft.
 await page.getByRole("link",{name:"Use in editor"}).click();
 await page.getByText("Guest draft",{exact:true}).waitFor({timeout:90000});
 await page.getByRole("button",{name:"Preview",exact:true}).click();
 await page.locator(".preview-frame").first().getByText(t.children[0].text,{exact:true}).waitFor({timeout:90000});
 assert(!writes.some(v=>/draft_save|publish|review/u.test(v)));
 console.log("Verified public template gallery:",templates.length,"templates, immutable artifacts, 1440/390/320, private guest clone.");
}finally{await browser.close();}
