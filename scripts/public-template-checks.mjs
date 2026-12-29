// Built production asset route (no fixture auth, no account writes).
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdirSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {chromium} from "playwright-core";
import {assertCompactTemplateCards} from "./compact-template-card-assertions.mjs";
import {publishedTemplates} from "../packages/templates/published-catalog.ts";
import {editorPresetFamilies,filterVerifiedDownloads} from "../packages/templates/editor-presets.ts";
import {historicalReleases,historicalTemplates} from "../packages/templates/historical-catalog.ts";
const origin=new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const templates=publishedTemplates(),families=editorPresetFamilies(templates);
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
 assert.match(await html.text(),/<h1[^>]*>Templates<\/h1>/u,"Public index should render content without JS");
 const privateRoute=await page.request.get(url("/resumes/templates"));
 assert.equal(privateRoute.headers()["x-robots-tag"],"noindex");
 assert.match(privateRoute.headers()["cache-control"],/no-store/u);
 assert(!((await sitemapText()).includes("/resumes/templates")));
 async function sitemapText(){return (await page.request.get(url("/sitemap.xml"))).text();}
 const staticContext=await browser.newContext({javaScriptEnabled:false,viewport:{width:1440,height:1000}});
 await staticContext.route("**/*",route=>new URL(route.request().url()).origin===origin.origin?route.continue():route.abort());
 try{const staticPage=await staticContext.newPage();await staticPage.goto(url("/templates/"));await staticPage.locator(".public-workspace-header").waitFor();assert.equal(await staticPage.locator(".tpl-card").count(),templates.length);assert.equal(await staticPage.getByRole("link",{name:"My templates",exact:true}).first().getAttribute("href"),"/resumes/templates");await staticPage.goto(url("/learn/"));await staticPage.getByRole("heading",{name:"Learn",exact:true}).waitFor();assert.equal(await staticPage.locator(".public-workspace-rail [aria-current=page]").getAttribute("href"),"/learn/");}finally{await staticContext.close();}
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
 // Previously published links survive current release replacement. Verify old-only
 // digest URLs directly; the current catalog remains the only card source.
 const currentUrls=new Set(templates.flatMap(t=>[...t.preview,...Object.values(t.variants)].map(a=>a.url)));
 const retained=new Set();
 for(const archive of historicalReleases)for(const previous of historicalTemplates(archive.manifest)){
  for(const a of [...previous.preview,...Object.values(previous.variants)]){
   if(currentUrls.has(a.url)||retained.has(a.url))continue;
   retained.add(a.url);
   const r=await page.request.get(url(a.url));assert.equal(r.status(),200);assert.equal(hash(await r.body()),a.sha256);
   assert.equal(r.headers()["content-type"],"mime" in a?a.mime:"image/png");
   assert.equal(Number(r.headers()["content-length"]),a.bytes);assert.match(r.headers()["cache-control"],/immutable/u);
   if("filename" in a)assert.match(r.headers()["content-disposition"],/attachment/u);
   const head=await page.request.head(url(a.url));assert.equal(head.status(),200);assert.equal(Number(head.headers()["content-length"]),a.bytes);
  }
 }
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:width===1440?1000:844});
  await page.goto(url("/templates/"),{waitUntil:"domcontentloaded",timeout:90000});
  await page.locator(".tpl-card").first().waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll(".tpl-thumbnail")].filter(i=>i.getBoundingClientRect().top<innerHeight).every(i=>i.complete&&i.naturalWidth>0));
  assert.equal(await page.locator(".tpl-card").count(),templates.length);
  console.log("Public light compact cards",await assertCompactTemplateCards(page));
  if(screenDir)await page.screenshot({timeout:90000,path:join(screenDir,"gallery-"+width+".png")});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth&&document.documentElement.scrollWidth<=innerWidth),"No horizontal overflow");
  const search=page.getByRole("searchbox",{name:"Search templates"});
  await search.fill(t.title);
  await page.waitForFunction(count=>document.querySelectorAll(".tpl-card").length===count,filterVerifiedDownloads(templates,families,t.title,[]).length);
  await search.fill("not-a-real-template-zzzz");
  await page.getByText("No templates found",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Clear search and filters",exact:true}).click();
  {
    await page.getByRole("button",{name:"Filters",exact:true}).click();
    const sheet=page.getByRole("dialog",{name:"Filter templates"});
    await sheet.waitFor();await sheet.getByText(t.types[0],{exact:true}).click();
    const filtered=filterVerifiedDownloads(templates,families,"",[t.types[0]]).length;
    await sheet.getByRole("button",{name:"Show "+filtered+" templates"}).click();
    await page.locator(".tpl-chips").waitFor();
    assert.equal(await page.locator(".tpl-card").count(),filtered);
    await page.getByRole("button",{name:"Remove "+t.types[0]+" filter",exact:true}).click();
  }
  const examples=templates.filter(p=>p.exampleOf);
  await page.getByRole("button",{name:"Role examples",exact:true}).click();
  assert.equal(await page.locator(".tpl-card").count(),examples.length);
  if(examples.length){
    assert(await page.getByRole("heading",{name:"Role examples",exact:true}).isVisible());
    const ex=examples[0];
    await search.fill(ex.title);
    await page.waitForFunction(count=>document.querySelectorAll(".tpl-card").length===count,filterVerifiedDownloads(templates,families,ex.title,[],"examples").length);
    await search.fill("");
    console.log("Role example compact cards",await assertCompactTemplateCards(page));
  }
  await page.getByRole("button",{name:"Template styles",exact:true}).click();
  assert.equal(await page.locator(".tpl-card").count(),templates.filter(p=>!p.exampleOf).length);
  await page.getByRole("button",{name:"All",exact:true}).click();
  await page.getByRole("button",{name:"Editor presets",exact:true}).click();
  assert.equal(await page.locator(".tpl-card").count(),families.length);
  assert.match(await page.locator(".tpl-count").innerText(),/127 presets total/u);
  assert.equal(await page.locator(".tpl-format-chips").count(),0,"Editor presets must not claim verified files");
  console.log("Public preset compact cards",await assertCompactTemplateCards(page,{presets:true}));
  const variantCard=page.getByRole("button",{name:/^Browse .+ variants$/u}).first();await variantCard.focus();await page.keyboard.press("Enter");
  const variants=page.getByRole("dialog",{name:/variants/});
  await variants.waitFor();
  assert.equal(await variants.locator(".tpl-variant-row").count(),families[0].variants.length);
  await page.keyboard.press("Escape");await variants.waitFor({state:"hidden"});
  if(screenDir&&width===1440)await page.screenshot({timeout:90000,path:join(screenDir,"presets-"+width+".png")});
  await page.getByRole("button",{name:"Verified downloads",exact:true}).click();
  if(width===1440){
    const rail=page.locator(".public-workspace-rail"); const firstWidth=await rail.evaluate(el=>el.getBoundingClientRect().width);
    assert.equal(firstWidth,208);
    await page.getByRole("button",{name:"Collapse sidebar",exact:true}).click();
    assert.equal(await rail.evaluate(el=>el.getBoundingClientRect().width),56);
    await page.getByRole("button",{name:"Browse folders",exact:true}).click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");await page.getByRole("dialog").waitFor({state:"hidden"});
    assert.equal(await rail.evaluate(el=>el.getBoundingClientRect().width),56);
    await page.getByRole("button",{name:"Expand sidebar",exact:true}).click();
    assert.equal(await rail.evaluate(el=>el.getBoundingClientRect().width),208);
  }else{
    await page.getByRole("button",{name:"Open navigation",exact:true}).click();
    const nav=page.getByRole("dialog");await nav.waitFor();assert.equal(await nav.getByRole("link",{name:"Learn",exact:true}).getAttribute("href"),"/learn/");
    if(screenDir&&width===390)await page.screenshot({timeout:90000,path:join(screenDir,"menu-"+width+".png")});
    await page.keyboard.press("Escape");await nav.waitFor({state:"hidden"});
  }
  await page.getByRole("button",{name:"Toggle color theme",exact:true}).click();
  assert(await page.evaluate(()=>document.documentElement.classList.contains("dark")));
  console.log("Public dark compact cards",await assertCompactTemplateCards(page));
  if(screenDir)await page.screenshot({timeout:90000,path:join(screenDir,"gallery-dark-"+width+".png")});
  await page.goto(url("/learn/"));
  await page.getByRole("heading",{name:"Learn",exact:true}).waitFor();
  assert(await page.evaluate(()=>document.documentElement.classList.contains("dark")),"Theme persisted before Learn hydration");
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),"Learn no overflow");
  if(screenDir)await page.screenshot({timeout:90000,path:join(screenDir,"learn-"+width+".png")});
  await page.goto(url("/templates/"));
  assert(await page.evaluate(()=>document.documentElement.classList.contains("dark")),"Theme persisted before gallery hydration");
  await page.getByRole("button",{name:"Toggle color theme",exact:true}).click();
  assert(await page.evaluate(()=>document.documentElement.classList.contains("light")));
  const detailCard=page.getByRole("link",{name:"Open "+t.title+" template details",exact:true});
  await detailCard.focus();await page.keyboard.press("Enter");
  await page.waitForURL("**/templates/"+t.slug+"/");await page.getByRole("heading",{name:t.title,exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector(".tpl-detail-paper")?.complete&&document.querySelector(".tpl-detail-paper")?.naturalWidth>0);
  if(screenDir)await page.screenshot({timeout:90000,path:join(screenDir,"detail-"+width+".png"),fullPage:width!==1440});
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
    if(screenDir)await page.screenshot({timeout:90000,path:join(screenDir,"latex-"+width+".png")});
    const saved=page.waitForEvent("download");await sheet.getByRole("link",{name:/Download (ZIP|\.tex)/}).click();const d=await saved;
    assert.equal(hash(readFileSync(await d.path())),(zip||t.variants.tex).sha256);
    await page.keyboard.press("Escape");await sheet.waitFor({state:"hidden"});
  }
 }
 // Every additional advertised native format has an actual card/detail
 // affordance and a same-origin direct download, not just a successful HTTP asset.
 const moreNative=templates.filter(p=>p.slug!==t.slug&&(p.variants.docx||p.variants["zip-fonts"]));
 assert(["double","ivy","classic","timeline"].every(slug=>moreNative.some(p=>p.slug===slug&&p.variants.docx)));
 assert(moreNative.find(p=>p.slug==="timeline")?.variants["zip-fonts"]);
 for(const p of moreNative){
  const width=p.slug==="timeline"?390:1440;
  await page.setViewportSize({width,height:width===390?844:1000});
  await page.goto(url("/templates/"),{waitUntil:"domcontentloaded",timeout:90000});
  const card=page.getByRole("link",{name:"Open "+p.title+" template details",exact:true});
  const badges=card.locator(".tpl-format-chips");
  if(p.variants.docx)await badges.getByText("DOCX",{exact:true}).waitFor();
  if(p.variants["zip-fonts"])await badges.getByText("ZIP",{exact:true}).waitFor();
  await card.click();await page.waitForURL("**/templates/"+p.slug+"/");
  await page.getByRole("heading",{name:p.title,exact:true}).waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth&&document.documentElement.scrollWidth<=innerWidth));
  async function exactDownload(link,artifact){
   assert.equal(await link.getAttribute("href"),artifact.url);
   assert.equal(await link.getAttribute("download"),artifact.filename);
   const [download]=await Promise.all([page.waitForEvent("download"),link.click()]);
   assert.equal(download.suggestedFilename(),artifact.filename);assert.equal(await download.failure(),null);
   const bytes=readFileSync(await download.path());assert.equal(bytes.length,artifact.bytes);assert.equal(hash(bytes),artifact.sha256);
  }
  if(p.variants.docx)await exactDownload(page.getByRole("link",{name:/Download Word/}),p.variants.docx);
  if(p.variants["zip-fonts"]){
   await page.getByRole("button",{name:/LaTeX/}).click();const sheet=page.getByRole("dialog",{name:"Download LaTeX"});await sheet.waitFor();
   await sheet.getByText("Licensed fonts included",{exact:true}).waitFor();
   assert.equal(await sheet.getByText("Single .tex file",{exact:true}).count(),p.variants.tex?1:0);
   if(screenDir&&p.slug==="timeline")await page.screenshot({timeout:90000,path:join(screenDir,"timeline-latex-mobile.png")});
   await exactDownload(sheet.getByRole("link",{name:"Download ZIP",exact:true}),p.variants["zip-fonts"]);
   await page.keyboard.press("Escape");await sheet.waitFor({state:"hidden"});
  }
  console.log("Verified additional native downloads",p.slug,width);
 }
 // All newly verified richer examples retain exact page controls and real direct downloads.
 for(const [i,example] of templates.filter(p=>p.exampleOf).entries()){
  const width=i%2===0?1440:390;
  await page.setViewportSize({width,height:width===390?844:1000});
  await page.goto(url("/templates/"+example.slug+"/"),{waitUntil:"domcontentloaded",timeout:90000});
  await page.getByRole("heading",{name:example.title,exact:true}).waitFor();
  assert.equal(example.preview.length,example.expectedPages);
  await page.getByText("Fictional role example",{exact:true}).waitFor();
  if(example.exampleOf==="executive")assert.equal(await page.getByRole("link",{name:"Executive editor preset",exact:true}).getAttribute("href"),"/resumes/new?preset=preset-executive");
  else assert.equal(await page.locator(".tpl-example-origin a").getAttribute("href"),"/templates/"+example.exampleOf+"/");
  for(let n=0;n<example.preview.length;n++){
    if(n>0)await page.getByRole("button",{name:"Next page",exact:true}).click();
    assert.equal(await page.locator(".tpl-detail-paper").getAttribute("src"),example.preview[n].url);
    await page.waitForFunction(()=>document.querySelector(".tpl-detail-paper")?.complete&&document.querySelector(".tpl-detail-paper")?.naturalWidth>0);
  }
  if(example.preview.length>1){assert(await page.getByRole("button",{name:"Next page",exact:true}).isDisabled());await page.getByRole("button",{name:"Previous page",exact:true}).click();assert.equal(await page.locator(".tpl-detail-paper").getAttribute("src"),example.preview[0].url);}
  const [download]=await Promise.all([page.waitForEvent("download"),page.getByRole("link",{name:"Download PDF",exact:true}).click()]);
  assert.equal(download.suggestedFilename(),example.variants.pdf.filename);
  assert.equal(hash(readFileSync(await download.path())),example.variants.pdf.sha256);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  if(screenDir)await page.screenshot({timeout:90000,path:join(screenDir,"example-"+example.slug+"-"+width+".png"),fullPage:width!==1440});
 }
 await page.setViewportSize({width:320,height:844});
 const clone=templates.find(p=>p.exampleOf&&p.expectedPages===2)??templates.find(p=>p.exampleOf)??t;
 await page.goto(url("/templates/"+clone.slug+"/"),{waitUntil:"domcontentloaded",timeout:90000});
 assert.deepEqual(writes,[],"Public search, preview and downloads must never touch API or mutate anything");
 assert.deepEqual(errors,[]);
 // Explicitly opening a template creates only a local guest draft.
 await page.getByRole("link",{name:"Use in editor"}).click();
 await page.getByText("Guest draft",{exact:true}).waitFor({timeout:90000});
 await page.getByRole("button",{name:"Preview",exact:true}).click();
 await page.locator(".preview-frame").first().getByText(clone.children[0].text,{exact:true}).waitFor({timeout:90000});
 assert(!writes.some(v=>/draft_save|publish|review/u.test(v)));
 console.log("Verified public template gallery:",templates.length,"templates, immutable artifacts, 1440/390/320, private guest clone.");
}finally{await browser.close();}
