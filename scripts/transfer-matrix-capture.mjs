// Browser-side capture of a fictional, independently authored input. Run with ci-browser.mjs.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import {rasterBrowserIdentity,rasterChromiumArgs,sha256File} from "./raster-browser-pin.mjs";
import {captureSavedPreview} from "./capture-saved-preview.mjs";

const dir=resolve(process.env.TRANSFER_CASE_DIR);
for(const name of ["browser-evidence.json","manifest.json","native-results.json"]) assert(!existsSync(join(dir,name)),"Use a fresh case directory: "+name);
const spec=JSON.parse(readFileSync(join(dir,"source.json"),"utf8"));
const origin=new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
assert.equal(spec.fictional,true,"Use independently authored fictional fixtures only");
assert(["pdf","tex","zip"].includes(spec.source_format));
assert(/^[a-z0-9][a-z0-9-]{0,79}$/.test(spec.id));
assert.equal(spec.source_input,"source."+spec.source_format);
const hash=p=>createHash("sha256").update(readFileSync(join(dir,p))).digest("hex");
assert.equal(hash(spec.source_input),spec.source_sha256);
assert.equal(hash("reference.pdf"),spec.reference_sha256);
const browserIdentity=await rasterBrowserIdentity();
const browser=await chromium.launch({executablePath:browserIdentity.path,args:rasterChromiumArgs});
const api=async(key,body)=>{
 const res=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const data=await res.json();assert(res.ok,JSON.stringify(data));return data;
};
try{
 const page=await browser.newPage({viewport:{width:1860,height:1350}, deviceScaleFactor:1,acceptDownloads:true,reducedMotion:"reduce",colorScheme:"light"});
 await page.route("**/*",route=>{const url=new URL(route.request().url());return url.origin===origin.origin||["data:","blob:"].includes(url.protocol)?route.continue():route.abort();});
 await page.goto(new URL("/resumes",origin).href);
 await page.getByRole("button",{name:"Import resume",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Import resume"});
 await dialog.getByLabel("Resume file").setInputFiles(join(dir,spec.source_input));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 const nameField=dialog.getByLabel("Resume name");
 const blocked=dialog.getByText("Blocked: Could not continue",{exact:true});
 await nameField.or(blocked).waitFor({timeout:90000});
 if(await blocked.isVisible()){
  const reason=await dialog.innerText();
  const unchanged=(await api("workspace",{})).drafts.every(d=>d.name!=="Matrix fixture "+spec.id);
  writeFileSync(join(dir,"capture-failure.json"),JSON.stringify({blocked:true,reason,saved_revision:null,unchanged},null,2));
  await dialog.screenshot({path:join(dir,"blocked-review.png")});
  const ref=path=>({path,sha256:hash(path)});
  writeFileSync(join(dir,"manifest.json"),JSON.stringify({schemaVersion:1,dpi:96,rgb_tolerance:0,cases:[],rejections:[],blocked_cases:[{id:spec.id,source_format:spec.source_format,source_input:ref(spec.source_input),source_reference_pdf:ref("reference.pdf"),report:ref("capture-failure.json")}]},null,2));
  throw Error("Source import blocked: see capture-failure.json");
 }
 await dialog.getByLabel("Resume name").fill("Matrix fixture "+spec.id);
 // Apply only independently verified, user-visible source review proposals.
 if(spec.source_format==="pdf"){
  console.log("Source extraction complete; grouping");
  const regionGroups=dialog.getByRole("button",{name:/Review source region grouping/});if(await regionGroups.count())await regionGroups.click();
  for(const kind of ["header","heading","experience-heading"])for(let i=0;i<180;i++){const option=dialog.getByRole("button",{name:"Use source region "+kind,exact:true}).first();if(!await option.count()||!await option.isVisible())break;await option.click();}
  const groups=dialog.getByRole("button",{name:/Review suggested PDF grouping/});if(await groups.count())await groups.click();
  for(const kind of ["heading","bullet","role"])for(let i=0;i<180;i++){const option=dialog.getByRole("button",{name:"Use suggested "+kind,exact:true}).first();if(!await option.count()||!await option.isVisible())break;await option.click();}
  for(let i=0;i<180;i++){const date=dialog.getByRole("button",{name:/^Attach date .* to role$/}).first();if(!await date.count()||!await date.isVisible())break;await date.click();}
  for(let i=0;i<180;i++){const detail=dialog.getByRole("button",{name:/^Attach right-aligned source detail /}).first();if(!await detail.count()||!await detail.isVisible())break;await detail.click();}
  console.log("Source grouping and dates done; joining lines");
  const wraps=dialog.getByRole("button",{name:/Review source line wraps/});if(await wraps.count())await wraps.click();
  for(let i=0;i<180;i++){const join=dialog.getByRole("button",{name:"Join source lines",exact:true}).first();if(!await join.count()||!await join.isVisible())break;await join.click();}
 }
 // Preserve independently detected paper, if the product offers the reviewed choice.
 console.log("Source joins done; reviewing presentation");
 const paper=dialog.getByLabel(/Use (detected source|declared TeX) paper:/);
 if(await paper.count()&&await paper.isEnabled())await paper.check();
 const authoredFlow=dialog.getByLabel(/Preserve authored TeX columns and page breaks/);let authoredFlowAccepted=false;const authoredInline=dialog.getByLabel(/Preserve authored inline headings/);let authoredInlineAccepted=false;
 for(const label of [/Use declared TeX typography/,/Use declared TeX margins:/,/Preserve authored TeX columns and page breaks/,/Use verified TeX date typography:/,/Use verified TeX link styling:/,/Use declared TeX list spacing/,/Use verified mixed source run sizes/,/Use measured source text sizes/,/Use exact-name bundled source faces/,/Use measured uniform source text colors/,/Use verified mixed source run colors/,/Use verified source link accent:/,/Use verified source links without underlines/,/Use observed left text inset:/,/Use verified mixed source emphasis/,/Use verified source date typography:/,/Use verified source right-side typography/,/Use verified source underlines/,/Use verified source side insets:/,/Use reviewed editable page regions/,/Use verified source region background/,/Use verified source bullet marker geometry/,/Use verified source justification/,/Use reviewed source line pitch/]) {
  const option=dialog.getByLabel(label);if(await option.count()&&await option.isEnabled()){console.log("Accepting",String(label));await option.check();if(String(label).includes("Preserve authored TeX columns and page breaks"))authoredFlowAccepted=true;}
 }
 if(authoredFlowAccepted)assert(await authoredFlow.count()===1&&await authoredFlow.isChecked(),"Previously accepted authored TeX flow was reset by independent presentation choices");
 if(await authoredInline.count()&&await authoredInline.isEnabled()){console.log("Accepting authored inline headings");await authoredInline.check();authoredInlineAccepted=true;}
 if(spec.source_format!=="pdf"){
  const measure=dialog.getByRole("button",{name:"Review measured authored TeX layout",exact:true});
  if(await measure.count()&&await measure.isEnabled()){
   console.log("Measuring authored TeX layout");await measure.click();const option=dialog.getByLabel(/Use reviewed authored TeX layout/),none=dialog.getByText("No authored layout rows met the measured safeguards.",{exact:true});
   try{await option.or(none).first().waitFor({timeout:30000});}catch(e){writeFileSync(join(dir,"tex-layout-review-failure.txt"),await dialog.innerText());throw e;}
   if(await option.count()&&await option.isEnabled())await option.check();
  }
  if(authoredInlineAccepted)assert(await authoredInline.count()===1&&await authoredInline.isChecked(),"Previously accepted authored inline heading was reset by independent layout review");
 }
 if(spec.source_format==="pdf"){
  const tracking=dialog.getByRole("button",{name:"Review measured source letter spacing",exact:true});
  if(await tracking.count()&&await tracking.isEnabled()){
   console.log("Measuring source letter spacing");await tracking.click();const option=dialog.getByLabel(/Use verified source letter spacing/),none=dialog.getByText("No headings met the measured letter spacing safeguards.",{exact:true});
   await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled())await option.check();
  }
  const words=dialog.getByRole("button",{name:"Review measured source word spacing",exact:true});
  if(await words.count()&&await words.isEnabled()){
    await words.click();const option=dialog.getByLabel(/Use verified source word spacing/),none=dialog.getByText("No source rows met the measured word spacing safeguards.",{exact:true});
    await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled())await option.check();
  }
  const divider=dialog.getByRole("button",{name:"Review measured source dividers",exact:true});
  if(await divider.count()&&await divider.isEnabled()){
    await divider.click();const option=dialog.getByLabel(/Use reviewed source dividers/),none=dialog.getByText("No source dividers met the measured spacing safeguards.",{exact:true});
    await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled())await option.check();
  }
  const regional=dialog.getByRole("button",{name:"Review measured regional spacing",exact:true});
  if(await regional.count()&&await regional.isEnabled()){
    console.log("Measuring regional spacing");await regional.click();const option=dialog.getByLabel(/Use reviewed regional spacing/),none=dialog.getByText("No regional rows met the measured spacing safeguards.",{exact:true});
    try{await option.or(none).first().waitFor({timeout:30000});}catch(e){writeFileSync(join(dir,"regional-review-failure.txt"),await dialog.innerText());await dialog.screenshot({path:join(dir,"regional-review-failure.png")});throw e;}if(await option.count()&&await option.isEnabled())await option.check();
  }
  const measure=dialog.getByRole("button",{name:"Review measured source spacing",exact:true});
  if(await measure.count()&&await measure.isEnabled()){
   await measure.click();
   const gaps=dialog.getByLabel(/Use reviewed source spacing/),top=dialog.getByLabel(/Use measured source top inset:/),none=dialog.getByText("No adjacent rows met the measured spacing safeguards.",{exact:true});
   await gaps.or(top).or(none).first().waitFor({timeout:30000});
   for(const choice of [gaps,top])if(await choice.count()&&await choice.isEnabled())await choice.check();
  }
 }
 if(authoredFlowAccepted)assert(await authoredFlow.count()===1&&await authoredFlow.isChecked(),"Authored TeX flow consent was lost before final save");
 const acknowledgement=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
 const review=await dialog.innerText();
 writeFileSync(join(dir,"review.txt"),review);
 await dialog.screenshot({path:join(dir,"review.png")});
 if(await acknowledgement.count())await acknowledgement.check();
 assert.equal((await api("workspace",{})).drafts.filter(d=>d.name==="Matrix fixture "+spec.id).length,0);
 await dialog.getByRole("button",{name:"Create imported resume"}).click();
 await dialog.waitFor({state:"hidden",timeout:90000});
 await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
 const draft=(await api("workspace",{})).drafts.find(d=>d.name==="Matrix fixture "+spec.id);
 assert(draft);assert.equal(draft.revision,1);
 const pinned=(await api("resume_preview",{id:draft.id,revision:draft.revision})).draft;
 const canonical=(nodes)=>nodes.map(({children=[],...node})=>({...node,children:canonical(children)}));
 assert.deepEqual(canonical(pinned.children),canonical(draft.children));
 assert.deepEqual(pinned.design,draft.design);
 writeFileSync(join(dir,"fixture.json"),JSON.stringify({revision:draft.revision,design:pinned.design,children:pinned.children},null,2));
 // Reload before collecting any outputs to guarantee saved state.
 await page.reload();
 await page.locator(".shell .toast").waitFor({state:"hidden",timeout:15000});
 const pages=await captureSavedPreview(page,pinned,dir);
 await page.getByRole("button",{name:"Export options",exact:true}).click();
 const sheet=page.getByRole("dialog",{name:"Export options"});
 await sheet.getByText("Saved revision "+draft.revision,{exact:false}).waitFor();
 const downloads=[];
 for(const [format,selection,file] of [["pdf","pdf","export.pdf"],["latex-zip","latex","export.zip"],["docx","docx","export.docx"]]){
  const formatSelect=sheet.locator('select:has(option[value="docx"])');assert.equal(await formatSelect.count(),1,"Export format select is not unique");await formatSelect.selectOption(selection);
  const portrait=sheet.getByRole("checkbox",{name:"Portrait",exact:true});if(await portrait.count()&&await portrait.isEnabled()&&!await portrait.isChecked())await portrait.check();
  if(format==="latex-zip"){const fonts=sheet.getByRole("checkbox",{name:"Include licensed fonts",exact:true});if(await fonts.count()&&await fonts.isEnabled()&&!await fonts.isChecked())await fonts.check();}
  let trigger;
  if(format==="pdf"){await sheet.getByRole("button",{name:"Export PDF",exact:true}).click();trigger=sheet.getByRole("link",{name:"Download PDF",exact:true});}
  else if(format==="latex-zip"){await sheet.getByRole("button",{name:"Export LaTeX ZIP",exact:true}).click();trigger=sheet.getByRole("link",{name:"Download LaTeX ZIP",exact:true});}
  else trigger=sheet.getByRole("button",{name:"Download Word DOCX",exact:true});
  try{await trigger.waitFor({timeout:90000});}catch(e){writeFileSync(join(dir,"download-"+format+"-failure.txt"),await sheet.innerText());throw e;}
  const [download]=await Promise.all([page.waitForEvent("download",{timeout:90000}),trigger.click({noWaitAfter:true})]);assert.equal(await download.failure(),null);
  await download.saveAs(join(dir,file));
  downloads.push({format,file,sha256:hash(file),revision:draft.revision});
  const latest=(await api("resume_preview",{id:draft.id,revision:draft.revision})).draft;
  assert.deepEqual(latest,pinned);
  assert.equal((await api("workspace",{})).drafts.find(d=>d.id===draft.id).revision,draft.revision);
 }
 assert.equal(await sha256File(browserIdentity.path),browserIdentity.sha256,"Chromium changed during editor capture");
 writeFileSync(join(dir,"browser-evidence.json"),JSON.stringify({browserExecutableSha256:browserIdentity.sha256,pages,revision:draft.revision,downloads,previewSha256:hash("preview.json"),fixtureSha256:hash("fixture.json"),previewRasterSha256:Array.from({length:pages},(_,i)=>hash("preview-"+(i+1)+".png")),browser:browser.version()},null,2));
 console.log("Captured exact reviewed revision",draft.revision,"with",pages,"pages and",downloads.length,"downloaded outputs");
}finally{await browser.close()}
