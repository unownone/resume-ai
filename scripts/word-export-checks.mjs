// Local fictional owner snapshot: actual browser download and exact read-only REST equivalence.
import assert from "node:assert/strict";
import {chromium,devices} from "playwright-core";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {unzipSync} from "fflate";
import {wordNativeFixture} from "../test/fixtures/word-resume.mjs";
import { exportTrigger, exportDialog, selectFormat, setDisclosure } from "./export-dialog-helpers.mjs";
const proof=process.env.WORD_PROOF_DIR;
if(proof)mkdirSync(proof,{recursive:true});
const origin=new URL(process.env.BASE_URL||"http://127.0.0.1:5286");
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const api=async(key,body)=>{
 const res=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const data=await res.json();assert(res.ok,JSON.stringify(data));return data;
};
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 const workspace=await api("workspace",{});
 // Native writer fixture intentionally covers a legacy shape; the owner
 // editor uses a canonical experience subtree. Preserve the visible order by
 // placing its reflow marker immediately after the experience section.
 const children=structuredClone(wordNativeFixture.children);
 const work=children.find(n=>n.id==="work");
 work.kind="experience";
 const markerIndex=work.children.findIndex(n=>n.id==="marker");
 const [marker]=work.children.splice(markerIndex,1);
 children.splice(children.indexOf(work)+1,0,marker);
 work.children[0].children[0].text="Platform Engineer";
 const source={name:"Fictional Word export",folderId:workspace.folders[0].id,design:{...wordNativeFixture.design,font:"Inter",typography:{date:{font:"Source Serif 4",size:9,italic:true}}},children,photo:wordNativeFixture.photo};
 const saved=await api("draft_save",source),draft=saved.drafts.find(d=>d.name===source.name);assert(draft);
 const page=await browser.newPage({...devices["iPhone 13"],defaultBrowserType:undefined,acceptDownloads:true});
 const writes=[];
 page.on("request",req=>{if(req.method()==="POST"&&/\/api\/(?:draft_save|publish|save|private_pdf)/.test(new URL(req.url()).pathname))writes.push(req.url())});
 await page.goto(new URL("/resumes/"+draft.id,origin).href);
 await exportTrigger(page).click();
 const dialog=exportDialog(page);
 await selectFormat(dialog,"docx");
 await setDisclosure(dialog,"Customize");
 await dialog.getByRole("checkbox",{name:"EXCLUDED SECTION"}).uncheck();
 await dialog.getByRole("checkbox",{name:"Contact blocks"}).uncheck();
 const portrait=dialog.getByRole("checkbox",{name:"Portrait"});
 assert.equal(await portrait.isChecked(),false);
 await dialog.getByLabel("Page size").selectOption("Letter");
 await dialog.getByLabel("Filename").fill("fictional-word");
 await dialog.getByText("Word compatibility",{exact:true}).waitFor();
 await dialog.getByText(/Word requests the Inter font/).waitFor();
 await dialog.getByText(/Fonts are not embedded/).first().waitFor();
 const selection={id:draft.id,revision:draft.revision,sectionIds:["work","education","skills"],includeContact:false,includeLinks:true,includeImages:false,paper:"Letter",filename:"fictional-word"};
 const preflight=await api("export_docx",{...selection,preflightOnly:true});
 assert.equal("base64" in preflight,false);
 for(const warning of preflight.warnings)await dialog.getByText(warning,{exact:true}).waitFor();
 const download=async()=>{
   const pending=page.waitForEvent("download");await dialog.getByRole("button",{name:"Download Word DOCX"}).click({noWaitAfter:true});
   const file=await pending;assert.equal(file.suggestedFilename(),"fictional-word.docx");return readFileSync(await file.path());
 };
 if(proof)await page.screenshot({path:join(proof,"word-compatibility-mobile.png")});
 const omitted=await download();if(proof)writeFileSync(join(proof,"word-default.docx"),omitted);
 assert.equal(omitted.subarray(0,4).toString("hex"),"504b0304");
 assert.doesNotMatch(omitted.toString("utf8"),/EXCLUDED SECTION|NEVER EXPORT HIDDEN|alex@example.invalid|example.invalid\/excluded|rIdPortrait/);
 assert.deepEqual(Buffer.from((await api("export_docx",selection)).base64,"base64"),omitted);
 const retry=dialog.getByRole("link",{name:"Download Word again"});await retry.waitFor();
 await portrait.check();await retry.waitFor({state:"detached"});
 const included=await download();if(proof)writeFileSync(join(proof,"word-portrait.docx"),included);
 assert.match(included.toString("utf8"),/rIdPortrait/);assert.doesNotMatch(included.toString("utf8"),/PRIVATE-FIXTURE/);
 assert.deepEqual(Buffer.from((await api("export_docx",{...selection,includeImages:true})).base64,"base64"),included);
 const links=dialog.getByRole("checkbox",{name:"Clickable link targets"});
 await links.uncheck();await retry.waitFor({state:"detached"});
 const stripped=await download();if(proof)writeFileSync(join(proof,"word-redacted.docx"),stripped);
 assert.doesNotMatch(stripped.toString("utf8"),/https:\/\/example.org\/docs|TargetMode="External"/);
 assert.deepEqual(Buffer.from((await api("export_docx",{...selection,includeImages:true,includeLinks:false})).base64,"base64"),stripped);
 await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});
 await exportTrigger(page).click();
 await selectFormat(dialog,"docx");
 assert.equal(await portrait.isChecked(),false);
 assert.deepEqual(writes,[]);
 const current=(await api("workspace",{})).drafts.find(d=>d.id===draft.id);assert.equal(current.revision,draft.revision);assert.equal(current.publishedRevision,draft.publishedRevision);
 console.log("Mobile Word DOCX preflight before download, same exact owned server bytes, portrait opt-in/reset, link and section exclusion, stale URL invalidation, no save/publish.");
 await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});
 // The native fixture's date family is Liberation Serif (outside the API catalog).
 // This separate historical fixture has no date nodes; use its exact verified
 // alias for the unused date token as well, without changing visible content.
 const alias="Noto Sans (2.004)",historicalSource={name:"Fictional historical Word export",folderId:workspace.folders[0].id,design:{...wordNativeFixture.design,font:alias,typography:{date:{font:alias,size:9,italic:true}}},children:[
   {id:"name",type:"header",text:"Historical fictional",typography:{font:alias,weight:700}},
   {id:"body",type:"paragraph",text:"Fictional regular",typography:{font:alias,weight:400}},
   {id:"linked",type:"paragraph",text:"Fictional linked italic",typography:{font:alias,weight:400,italic:true},richText:[{text:"Fictional linked italic",href:"https://example.test"}]},
 ]};
 const historicalSaved=await api("draft_save",historicalSource),historical=historicalSaved.drafts.find(d=>d.name===historicalSource.name);assert(historical);
 await page.goto(new URL("/resumes/"+historical.id,origin).href);
 await exportTrigger(page).click();
 await selectFormat(dialog,"docx");
 const includeHistorical=dialog.getByRole("checkbox",{name:"Include exact reviewed fonts"});
 await includeHistorical.waitFor();assert.equal(await includeHistorical.isChecked(),false);
 await dialog.getByText(/Without licensed font embedding/).first().waitFor();
 const historicalArgs={id:historical.id,revision:historical.revision,filename:"fixture"};
 await dialog.getByLabel("Filename").fill("fixture");
 const historicalDownload=async()=>{
  const pending=page.waitForEvent("download");
  await dialog.getByRole("button",{name:"Download Word DOCX"}).click({noWaitAfter:true});
  const result=await pending;return readFileSync(await result.path());
 };
 const without=await historicalDownload();assert.equal(unzipSync(without)["word/fontTable.xml"],undefined);
 assert.deepEqual(without,Buffer.from((await api("export_docx",historicalArgs)).base64,"base64"));
 await includeHistorical.check();
 const preflightHistorical=await api("export_docx",{...historicalArgs,includeExactReviewedFonts:true,preflightOnly:true});
 assert.equal("base64" in preflightHistorical,false);
 for(const warning of preflightHistorical.warnings)await dialog.getByText(warning,{exact:true}).waitFor();
 const withFonts=await historicalDownload();
 assert.ok(unzipSync(withFonts)["word/fontTable.xml"]);assert.ok(withFonts.length<=1_000_000);
 assert.deepEqual(withFonts,Buffer.from((await api("export_docx",{...historicalArgs,includeExactReviewedFonts:true})).base64,"base64"));
 await setDisclosure(dialog,"Customize");
 await dialog.getByRole("checkbox",{name:"Clickable link targets"}).uncheck();
 await dialog.getByRole("link",{name:"Download Word again"}).waitFor({state:"detached"});
 assert.equal(await includeHistorical.isChecked(),false);
 const changed=await historicalDownload();assert.equal(unzipSync(changed)["word/fontTable.xml"],undefined);
 await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});
 await exportTrigger(page).click();
 await selectFormat(dialog,"docx");assert.equal(await includeHistorical.isChecked(),false);
 const live=(await api("workspace",{})).drafts.find(d=>d.id===historical.id);
 assert.equal(live.revision,historical.revision);assert.equal(live.publishedRevision,historical.publishedRevision);
 console.log("Reviewed historical Word fonts explicitly selected, exact browser/MCP compressed bytes and preflight match, selection/reset invalidates embedding and URL.");
}finally{await browser.close();}
