import { exportTrigger, exportDialog, selectFormat, setDisclosure } from "./export-dialog-helpers.mjs";
import { openImportDetails, openImportReview } from "./workspace-import-ui.mjs";
// Browser-side capture of a fictional, independently authored input. Run with ci-browser.mjs.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import {rasterBrowserIdentity,rasterChromiumArgs,sha256File} from "./raster-browser-pin.mjs";
import {captureSavedPreview} from "./capture-saved-preview.mjs";
import {verifySourceVectorLive} from "./verify-source-vector-live.mjs";
import {createMatrixNavigationGuard} from "./matrix-navigation-guard.mjs";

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
const navigation=createMatrixNavigationGuard();
let page;
async function capture(){
 page=await browser.newPage({viewport:{width:1860,height:1350}, deviceScaleFactor:1,acceptDownloads:true,reducedMotion:"reduce",colorScheme:"light"});
 page.on("request",request=>{
  if(!request.isNavigationRequest())return;
  try{if(request.frame()===page.mainFrame())navigation.documentRequest(request.url());}catch{/* pre-frame request */}
 });
 page.on("framenavigated",frame=>{if(frame===page.mainFrame())navigation.record("main-frame",frame.url());});
 page.on("response",response=>{if(!response.request().isNavigationRequest())return;try{if(response.request().frame()===page.mainFrame())navigation.record("document-response",{url:response.url(),status:response.status()});}catch{}});
 page.on("requestfailed",request=>navigation.record("request-failed",{url:request.url().slice(0,1000),failure:request.failure()?.errorText}));
 page.on("pageerror",error=>navigation.record("page-error",error.message));
 page.on("console",message=>{if(["warning","error","debug","log"].includes(message.type()))navigation.record("console:"+message.type(),message.text());});
 page.on("websocket",socket=>{
  // The only inspected payload is the local Vite HMR control message.
  if(!socket.url().startsWith("ws"))return;
  socket.on("framereceived",event=>{const payload=event.payload.toString().slice(0,3000);
   if(/"type"\s*:\s*"(?:full-reload|update|error|connected)"/u.test(payload))navigation.record("vite-hmr",payload);
  });
 });
 await page.route("**/*",route=>{const url=new URL(route.request().url());return url.origin===origin.origin||["data:","blob:"].includes(url.protocol)?route.continue():route.abort();});
 await page.goto(new URL("/resumes",origin).href);
 navigation.setPhase("import-review");
 const dialog=await openImportReview(page,join(dir,spec.source_input));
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
 await openImportDetails(dialog);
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
 const historical=spec.historical_font_review;
 if(historical){
  assert(historical.reference_sha256===spec.reference_sha256&&historical.faces.length>0,"Historical review must be pinned to the independent source reference");
  if(spec.source_format!=="pdf"){
   const choice=dialog.getByLabel("Declared TeX font version");assert(await choice.count()===1&&await choice.inputValue()==="","Source font version must not be assumed");
   await choice.selectOption(historical.family);
  }
 }
 const authoredFlow=dialog.getByLabel(/Preserve authored TeX columns and page breaks/);let authoredFlowAccepted=false,explicitAdoptedDateAccepted=false;const authoredInline=dialog.getByLabel(/Preserve authored inline headings/);let authoredInlineAccepted=false;
 for(const label of [/Use declared TeX typography/,/Use declared TeX margins:/,/Preserve authored TeX columns and page breaks/,/Use verified TeX date typography:/,/Use verified TeX link styling:/,/Use declared TeX list spacing/,/Use verified mixed source run sizes/,/Use measured source text sizes/,/Use verified mixed source emphasis/,/Use exact-name bundled source faces/,/Use measured uniform source text colors/,/Use verified mixed source run colors/,/Use verified source link accent:/,/Use verified source links without underlines/,/Use observed left text inset:/,/Use (?:verified source date typography|source date typography with explicitly selected font version):/,/Use verified source right-side typography/,/Use verified source underlines/,/Use verified source side insets:/,/Use reviewed editable page regions/,/Use verified source region background/,/Use verified source bullet marker geometry/,/Use verified source justification/,/Use reviewed source line pitch/]) {
  const option=dialog.getByLabel(label);if(await option.count()&&await option.isEnabled()){console.log("Accepting",String(label));await option.check();if(String(label).includes("Preserve authored TeX columns and page breaks"))authoredFlowAccepted=true;if(historical&&spec.source_format==="pdf"&&String(label).includes("Use exact-name bundled source faces")){
    const known=dialog.getByLabel(/Use corroborated historical source versions/);if(await known.count()&&await known.isEnabled())await known.check();
    const choice=dialog.getByLabel("Explicit choice for unresolved face versions");assert(await choice.count()===1&&await choice.inputValue()==="","Unresolved historical faces must not be silently selected");
    await choice.selectOption(historical.family);
    assert.equal(await choice.inputValue(),historical.family,"Historical source choice was not accepted");
    console.log("Explicitly reviewed historical source family",historical.family);
   }}
 }
 if(authoredFlowAccepted)assert(await authoredFlow.count()===1&&await authoredFlow.isChecked(),"Previously accepted authored TeX flow was reset by independent presentation choices");
 if(await authoredInline.count()&&await authoredInline.isEnabled()){console.log("Accepting authored inline headings");await authoredInline.check();authoredInlineAccepted=true;}
 if(spec.source_format!=="pdf"){
  const measure=dialog.getByRole("button",{name:"Review measured authored TeX layout",exact:true});
  if(await measure.count()&&await measure.isEnabled()){
   console.log("Measuring authored TeX layout");await measure.click();const option=dialog.getByLabel(/Use reviewed authored TeX layout/),none=dialog.getByText("No authored layout rows met the measured safeguards.",{exact:true});
   try{await option.or(none).first().waitFor({timeout:90000});}catch(e){writeFileSync(join(dir,"tex-layout-review-failure.txt"),await dialog.innerText());throw e;}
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
 let nativeAuthoredAccepted=false,regionNativeAccepted=false,terminalRegionAccepted=false,pdfAdjacentAccepted=false,styledBlankAccepted=false;
 {
   const nativeAnchor=dialog.getByRole("button",{name:"Review native Word display baselines",exact:true});
   if(await nativeAnchor.count()&&await nativeAnchor.isEnabled()){
      await nativeAnchor.click();const option=dialog.getByLabel("Use verified native Word display baselines"),none=dialog.getByText("No source display rows met the native baseline safeguards.");
      await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled()){nativeAuthoredAccepted=await dialog.getByText(/Complete literal authored flow verified for/).count()>0;await option.check();}
   }
 }
 let adoptedAccepted=false,texGlueAccepted=false,texMarkedAccepted=false,markedPreviewAccepted=false,lexicalPreviewAccepted=false,mixedAccepted=false,pitchAccepted=false;
 if(spec.source_format==="pdf"){
   const nativeAdvance=dialog.getByRole("button",{name:"Review native Word lexical advances",exact:true});
   if(await nativeAdvance.count()&&await nativeAdvance.isEnabled()){
      await nativeAdvance.click();const option=dialog.getByLabel(/Use verified native Word lexical advances/),none=dialog.getByText("No source lexical rows met the native advance safeguards.");
      await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled()){await option.check();const lexical=dialog.getByLabel("Use verified source lexical spacing in preview and PDF",{exact:true});if(await lexical.count()){await lexical.check();lexicalPreviewAccepted=true;}}
   }
   const nativeMixed=dialog.getByRole("button",{name:"Review native Word mixed baselines",exact:true});
   if(await nativeMixed.count()&&await nativeMixed.isEnabled()){
      await nativeMixed.click();const option=dialog.getByLabel(/Use verified native Word mixed baselines/),none=dialog.getByText("No mixed source rows met the native adjacent baseline safeguards.");
      await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled()){await option.check();mixedAccepted=true;}
   }
   const nativePitch=dialog.getByRole("button",{name:"Review native Word line pitch",exact:true});
   if(await nativePitch.count()&&await nativePitch.isEnabled()){
      await nativePitch.click();const option=dialog.getByLabel(/Use verified native Word line pitch/),none=dialog.getByText("No PDF source line groups met the native pitch safeguards.");
      await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled()){await option.check();pitchAccepted=true;}
   }
   const adjacent=dialog.getByRole("button",{name:"Review native Word adjacent PDF rows",exact:true});
   if(await adjacent.count()&&await adjacent.isEnabled()){
      await adjacent.click();const option=dialog.getByLabel(/Use verified native Word adjacent PDF rows/),none=dialog.getByText("No adjacent PDF rows met the native interval safeguards.");
      await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled()){await option.check();pdfAdjacentAccepted=true;}
   }
   const styledBlanks=dialog.getByRole("button",{name:"Review native Word marked PDF blanks",exact:true});
   if(await styledBlanks.count()&&await styledBlanks.isEnabled()){
      await styledBlanks.click();const option=dialog.getByLabel(/Use verified native Word marked PDF blanks/),none=dialog.getByText("No marked PDF rows met the native blank safeguards.");
      await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled()){await option.check();styledBlankAccepted=true;}
   }
 }else{
   const adopted=dialog.getByRole("button",{name:"Review native Word adopted font metrics",exact:true});
   if(await adopted.count()&&await adopted.isEnabled()){
    await adopted.click();const option=dialog.getByLabel(/Use verified native Word adopted font metrics/),none=dialog.getByText("No adopted font rows met the native advance safeguards.");
    await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled()){texGlueAccepted=await dialog.getByText(/Use verified native Word adopted font metrics.*adopted literal TeX glue/).count()>0;texMarkedAccepted=await dialog.getByText(/Use verified native Word adopted font metrics.*adopted marked TeX glue/).count()>0;await option.check();adoptedAccepted=true;if(texMarkedAccepted){const preview=dialog.getByLabel(/^Use source-modeled marked(?: and sentence|, plain and sentence)? spacing in preview and PDF$/);await preview.check();markedPreviewAccepted=true;}else{const sentence=dialog.getByLabel("Use source-modeled plain and sentence spacing in preview and PDF",{exact:true});if(await sentence.count())await sentence.check();}}
   }
   const intervals=dialog.getByRole("button",{name:"Review native Word authored intervals",exact:true});
   if(await intervals.count()&&await intervals.isEnabled()){
      await intervals.click();const option=dialog.getByLabel(/Use verified native Word authored intervals/),none=dialog.getByText("No authored intervals met the native region safeguards.");
      await option.or(none).first().waitFor({timeout:30000});if(await option.count()&&await option.isEnabled()){terminalRegionAccepted=await dialog.getByText(/Use verified native Word authored intervals.*source-modeled marked terminal/).count()>0;await option.check();regionNativeAccepted=true;}
   }
 }

 if(authoredFlowAccepted)assert(await authoredFlow.count()===1&&await authoredFlow.isChecked(),"Authored TeX flow consent was lost before final save");
 if(historical){
  const choice=dialog.getByLabel(spec.source_format==="pdf"?"Explicit choice for unresolved face versions":"Declared TeX font version");
  assert.equal(await choice.count(),1,"Historical source choice disappeared before final save");
  assert.equal(await choice.inputValue(),historical.family,"Historical review consent changed; re-review the dependent source presentation rather than capture an unapproved version");
  if(spec.source_format==="pdf"){
   const known=dialog.getByLabel(/Use corroborated historical source versions/);
   if(await known.count())assert(await known.isChecked(),"Corroborated historical review became stale");
   const dates=dialog.getByLabel(/Use (?:verified source date typography|source date typography with explicitly selected font version):/);
   if(await dates.count()){assert(await dates.isChecked(),"Reviewed date type became stale after historical selection");explicitAdoptedDateAccepted=await dialog.getByText(/Use source date typography with explicitly selected font version:/).count()>0;}
   const details=dialog.getByLabel(/Use verified source right-side typography/);
   if(await details.count())assert(await details.isChecked(),"Reviewed right-side type became stale after historical selection");
  }
 }
 if(pitchAccepted)assert(await dialog.getByLabel(/Use verified native Word line pitch/).isChecked(),"Native line pitch review became stale before save");
 if(lexicalPreviewAccepted)assert(await dialog.getByLabel("Use verified source lexical spacing in preview and PDF",{exact:true}).isChecked(),"Source lexical preview consent became stale");
 if(markedPreviewAccepted)assert(await dialog.getByLabel(/^Use source-modeled marked(?: and sentence|, plain and sentence)? spacing in preview and PDF$/).isChecked(),"Marked preview consent became stale");
 if(adoptedAccepted)assert(await dialog.getByLabel(/Use verified native Word adopted font metrics/).isChecked(),"Adopted font review became stale before save");
 const acknowledgement=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
 const review=await dialog.innerText();
 writeFileSync(join(dir,"review.txt"),review);
 await dialog.screenshot({path:join(dir,"review.png")});
 if(await acknowledgement.count())await acknowledgement.check();
 assert.equal((await api("workspace",{})).drafts.filter(d=>d.name==="Matrix fixture "+spec.id).length,0);
 navigation.setPhase("saving");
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
 if(historical){
  const fonts=[];const collect=value=>{if(!value||typeof value!=="object")return;if(typeof value.font==="string")fonts.push(value.font);for(const child of Object.values(value))collect(child);};
  collect(pinned.design);collect(pinned.children);
  assert(fonts.includes(historical.family),"Saved revision did not contain explicitly reviewed historical font");
  const canonicalFamily=historical.family.replace(/ \([^)]+\)$/u,"");
  assert(!fonts.includes(canonicalFamily),"Independent provenance identified this source version, but saved rows silently reverted to the current family");
 }
 if(explicitAdoptedDateAccepted)assert.equal(pinned.design.typography?.date?.font,historical.family,"Explicit adopted date typography must persist on exact saved revision");
 if(styledBlankAccepted)assert.ok(pinned.design.nativeStyledBlanks?.rows?.length,"Explicit marked PDF blank review must persist on exact saved revision");
 if(pdfAdjacentAccepted)assert.ok(pinned.design.nativePdfAdjacent?.pairs?.length,"Explicit adjacent PDF review must persist on exact saved revision");
 if(terminalRegionAccepted)assert.ok(pinned.design.nativeAuthoredRegions?.groups?.some(g=>g.terminalMarked),"Explicit terminal marked interval review must persist on exact saved revision");
 if(regionNativeAccepted)assert.ok((pinned.design.nativeAuthoredRegions?.groups?.length||pinned.design.nativeAuthoredRegions?.rightEntries?.length),"Explicit authored region review must persist on exact saved revision");
 // These pinned independently authored cases exercise the new region proofs.
 // A silently skipped review is not an accepted fidelity result.
 if(historical&&spec.id.startsWith("fictional-finops-10y-")){
  if(spec.source_format==="pdf"){
   assert(pinned.design.nativeAdvanceWitnesses?.titleRows?.length,"Expected independently verified source title review to persist");
   assert(pinned.design.nativeStyledBlanks?.rows?.some(r=>r.kind==="linked-bullet"),"Expected independently verified marked source bullet to persist");
  }else{
   assert(pinned.design.nativeAuthoredRegions?.groups?.some(g=>g.region==="left"),"Expected independently verified shaded left region to persist");
   assert(pinned.design.nativeAdvanceWitnesses?.titleRows?.length,"Expected independently verified literal authored title advances to persist");
   assert(pinned.design.nativeAdvanceWitnesses?.texLinkedBullets?.length,"Expected independently verified literal linked item advances to persist");
   assert(pinned.design.nativeAdvanceWitnesses?.texSentenceGaps?.rows?.length===2&&pinned.design.nativeAdvanceWitnesses.texSentenceGaps.preview===true,"Expected both exact adopted source sentence gaps and explicit preview consent to persist");
   assert(pinned.design.nativeAuthoredRegions?.rightEntries?.some(r=>r.exit),"Expected independently verified cumulative mixed-to-role interval to persist");
   if(spec.source_format==="tex")assert(markedPreviewAccepted,"Expected reviewed explicitly closed marked source paragraph to be accepted");
   if(spec.source_format==="zip"){
     assert(!markedPreviewAccepted&&!texMarkedAccepted&&!pinned.design.nativeAdvanceWitnesses?.texMarkedGlue,"Implicit nested ZIP paragraph EOF must not earn a marked source layout model");
     const terminal=pinned.design.nativeAuthoredRegions?.groups?.find(g=>g.terminalEntry)?.terminalEntry;
     assert(terminal&&terminal.basis==="literal-section-exit"&&!Object.hasOwn(terminal,"lineCount"),"Expected exact open terminal first-baseline preview review with no stored line count");
     assert(!pinned.design.nativeAuthoredRegions.groups.some(g=>g.terminalMarked));
     assert(terminal.naturalPrefix?.end>12&&/^[a-f0-9]{64}$/.test(terminal.naturalPrefix.assetSha256),"Expected open raw source natural prefix review without source line closure");
   }
  }
 }
 if(nativeAuthoredAccepted)assert.ok(pinned.design.nativeDisplayBaselines?.authoredFlow?.rows?.length,"Explicit complete authored native flow review must persist on exact saved revision");
 if(pitchAccepted)assert.ok(pinned.design.nativePitchWitness?.groups?.length,"Explicit native line pitch review must persist on exact saved revision");
 if(mixedAccepted)assert.ok(pinned.design.nativeMixedBaselines?.rows?.length,"Explicit mixed source review must persist on exact saved revision");
 if(texGlueAccepted)assert.ok(pinned.design.nativeAdvanceWitnesses?.texGlue?.rows?.length,"Explicit adopted TeX glue proof must persist on exact saved revision");
 if(lexicalPreviewAccepted)assert.equal(pinned.design.nativeAdvanceWitnesses?.sourcePreview,true,"Explicit source lexical preview consent must persist on exact saved revision");
 if(markedPreviewAccepted)assert.equal(pinned.design.nativeAdvanceWitnesses?.texMarkedGlue?.preview,true,"Explicit marked preview consent must persist on the saved revision");
 if(texMarkedAccepted)assert.ok(pinned.design.nativeAdvanceWitnesses?.texMarkedGlue?.rows?.length,"Explicit adopted marked TeX glue proof must persist on exact saved revision");
 if(adoptedAccepted)assert.equal(pinned.design.nativeAdvanceWitnesses?.basis,"reviewed-adopted-font","Explicit adopted font review must persist on exact saved revision");
 // Reload before collecting any outputs to guarantee saved state.
 navigation.setPhase("intentional-saved-reload");
 const savedUrl=page.url();
 const reload=await page.reload({waitUntil:"domcontentloaded",timeout:90000});
 assert(reload?.ok(),"Saved revision reload must respond successfully");
 assert.equal(page.url(),savedUrl,"Saved draft URL must survive reload");
 navigation.setPhase("export");
 await page.locator(".shell .toast").waitFor({state:"hidden",timeout:15000});
 const pages=await captureSavedPreview(page,pinned,dir);
 if(lexicalPreviewAccepted&&spec.id==="fictional-finops-10y-pdf")assert((await page.locator(".preview-frame [data-lexical-source-preview=true]").count())>=10,"Dense exact source lexical preview must actually verify multiple complete rows on saved revision");
 if(pinned.design.nativeAdvanceWitnesses?.texPlainPreview){
  assert((await page.locator(".preview-frame [data-lexical-source-preview=true]").count())>=4,"Actual saved preview must verify multiple plain source rows");
  if(["fictional-finops-10y-tex","fictional-finops-10y-zip"].includes(spec.id)){
    await verifySourceVectorLive(page,pinned);
    for(const id of ["import-row-52","import-row-53","import-row-58","import-row-59"])assert.equal(await page.locator(`.preview-frame [data-block-id="${id}"][data-lexical-source-preview=true]`).count(),1,"Expected exact reviewed title or linked source row "+id);
    if(spec.source_format==="tex")assert.equal(await page.locator(".preview-frame [data-block-id=import-row-61][data-marked-source-preview=true] [data-inline-space]").count(),22,"Exact closed marked source model must verify all original interior gaps on both lines");
  }
 }
 else if(pinned.design.nativeAdvanceWitnesses?.texSentenceGaps?.preview)assert.equal(await page.locator(".preview-frame [data-lexical-source-preview=true]").count(),pinned.design.nativeAdvanceWitnesses.texSentenceGaps.rows.length,"Actual saved preview must verify each accepted literal sentence gap");
 if(markedPreviewAccepted){assert.equal(await page.locator(".preview-frame [data-marked-source-preview=true]").count(),pinned.design.nativeAdvanceWitnesses.texMarkedGlue.rows.length,"Actual saved editor must verify each accepted marked source layout");assert(pinned.design.nativeAuthoredRegions?.groups?.some(g=>g.terminalMarked?.previewLineCount===2),"Source-modeled saved terminal must have actual verified two-line geometry");}
 if(spec.id==="fictional-finops-10y-zip"){
  const final=JSON.parse(readFileSync(join(dir,"preview.json"),"utf8")).pages.at(-1)?.blocks?.at(-1),flat=ns=>ns.flatMap(n=>[n,...flat(n.children??[])]),node=flat(pinned.children).find(n=>n.id===final?.id);
  assert(final?.text.endsWith("datasets.")&&node?.typography?.size&&node?.typography?.lineHeight,"Expected actual source-terminal editable block");
  const pitch=node.typography.size*node.typography.lineHeight;
  assert(Math.abs((final.rect[3]-final.rect[1])-pitch*3)<.25,"Independent implicit ZIP source terminal must retain three natural editor lines");
 }
 await exportTrigger(page).click();
 const sheet=exportDialog(page);
 await setDisclosure(sheet,"Customize");
 await sheet.getByText("Saved revision "+draft.revision,{exact:false}).waitFor();
 const downloads=[];
 for(const [format,selection,file] of [["pdf","pdf","export.pdf"],["latex-zip","latex","export.zip"],["docx","docx","export.docx"]]){
  const formatSelect=sheet.getByRole("radiogroup",{name:"Format",exact:true});assert.equal(await formatSelect.count(),1,"Export format select is not unique");await selectFormat(sheet,selection);
  const portrait=sheet.getByRole("checkbox",{name:"Portrait",exact:true});if(await portrait.count()&&await portrait.isEnabled()&&!await portrait.isChecked())await portrait.check();
  if(format==="latex-zip"){const fonts=sheet.getByRole("checkbox",{name:"Include licensed fonts",exact:true});if(await fonts.count()&&await fonts.isEnabled()&&!await fonts.isChecked())await fonts.check();
    const marked=sheet.getByRole("checkbox",{name:"Use reviewed source marked spacing",exact:true});
    if(spec.id==="fictional-finops-10y-tex"){assert(await marked.count()===1&&!await marked.isChecked()&&await marked.isEnabled(),"Loose independently terminated source marked LaTeX spacing must require separate explicit consent");await marked.check();}
    if(spec.id==="fictional-finops-10y-zip")assert.equal(await marked.count(),0,"Implicit EOF ZIP source cannot earn marked LaTeX spacing");
  }
  if(format==="docx"&&historical){
    const exactFonts=sheet.getByRole("checkbox",{name:"Include exact reviewed fonts"});
    assert(await exactFonts.count()===1&&!await exactFonts.isChecked(),"Historical Word fonts must be explicitly selected for the saved revision");
    await exactFonts.check();
    await sheet.getByText(/selected reviewed historical font versions are embedded/).waitFor({timeout:90000});
  }
  let trigger;
  if(format==="pdf"){trigger=sheet.getByRole("link",{name:"Download PDF",exact:true});}
  else if(format==="latex-zip"){trigger=sheet.getByRole("link",{name:"Download LaTeX ZIP",exact:true});}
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
}
try{
 await navigation.watch(capture());
}catch(error){
 const diagnostic={...navigation.diagnostic,error:error instanceof Error?error.message:String(error),url:page?.url()??null};
 if(page&&!page.isClosed()){
  try{diagnostic.document=await Promise.race([page.evaluate(()=>{
   const entry=performance.getEntriesByType("navigation")[0];
   const dialog=document.querySelector('[role="dialog"]');
   return {title:document.title,navigationType:entry?.type??null,dialog:dialog?.textContent?.slice(0,1800)??null,body:document.body?.innerText?.slice(0,1800)??null};
  }),new Promise(resolve=>setTimeout(()=>resolve({unavailable:"document diagnostic timed out"}),3000))]);}catch{}
  try{await page.screenshot({path:join(dir,"browser-failure.png"),timeout:5000});}catch{}
 }
 writeFileSync(join(dir,"browser-diagnostic.json"),JSON.stringify(diagnostic,null,2));
 console.error("Browser diagnostic:",JSON.stringify({phase:diagnostic.phase,unexpected:diagnostic.unexpected,url:diagnostic.url}));
 throw error;
}finally{await browser.close()}
