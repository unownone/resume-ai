import { openImportDetails, openImportReview } from "./workspace-import-ui.mjs";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {observedPreview,assertGuestPreview} from "./guest-preview-proof.mjs";
const built=process.env.RESUME_BUILT_UI==="1";
const origin=new URL(process.env.BASE_URL||"http://127.0.0.1:5285");
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
function pdf(objects){
 let out="%PDF-1.4\n";const offsets=[];
 for(const [i,object] of objects.entries()){offsets.push(Buffer.byteLength(out,"latin1"));out+=`${i+1} 0 obj\n${object}\nendobj\n`;}
 const xref=Buffer.byteLength(out,"latin1");
 out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
 return Buffer.from(out,"latin1");
}
const stream=[
 "BT /F1 22 Tf 36 750 Td (Synthetic Name) Tj ET",
 "BT /F1 13 Tf 36 708 Td (Experience) Tj ET",
 "BT /F1 10 Tf 36 680 Td (Fictional Studio) Tj ET",
 "BT /F1 11 Tf 36 658 Td (Platform Engineer) Tj ET",
 "BT /F1 9 Tf 510 658 Td (2021-2024) Tj ET",
 "0.8 0 0 rg BT /F1 10 Tf 36 630 Td (Measured red text) Tj ET 0 g",
 "BT /F1 10 Tf 36 610 Td (Linked label) Tj ET",
 "1 0 0 RG 1 w 36 599 m 575 599 l S",
 "0 G 0.9 w 36 575 140 16 re S",
 "q 16 0 0 16 540 730 cm /Im1 Do Q"
].join("\n");
const content=s=>`<< /Length ${Buffer.byteLength(s,"latin1")} >>\nstream\n${s}\nendstream`;
const img="ff0000>";
const base=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
 "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> /XObject << /Im1 7 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>",
 "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",content(stream),
 "<< /Type /Annot /Subtype /Link /Rect [35 608 100 622] /A << /S /URI /URI (https://example.test/evidence) >> >>",
 `<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length ${img.length} >>\nstream\n${img}\nendstream`];
const source=pdf(base);
const imageOnly=pdf(base.map((obj,i)=>i===4?content("q 16 0 0 16 36 700 cm /Im1 Do Q"):obj));
// Synthetic encrypted PDF generated with PyMuPDF; no user records.
const encrypted=Buffer.from("JVBERi0xLjcKJcK1wrYKCjEgMCBvYmoKPDwvVHlwZS9DYXRhbG9nL1BhZ2VzIDIgMCBSPj4KZW5kb2JqCgoyIDAgb2JqCjw8L1R5cGUvUGFnZXMvQ291bnQgMS9LaWRzWzQgMCBSXT4+CmVuZG9iagoKMyAwIG9iago8PC9Gb250PDwvaGVsdiA1IDAgUj4+Pj4KZW5kb2JqCgo0IDAgb2JqCjw8L1R5cGUvUGFnZS9NZWRpYUJveFswIDAgNTk1IDg0Ml0vUm90YXRlIDAvUmVzb3VyY2VzIDMgMCBSL1BhcmVudCAyIDAgUi9Db250ZW50c1s2IDAgUl0+PgplbmRvYmoKCjUgMCBvYmoKPDwvVHlwZS9Gb250L1N1YnR5cGUvVHlwZTEvQmFzZUZvbnQvSGVsdmV0aWNhL0VuY29kaW5nL1dpbkFuc2lFbmNvZGluZz4+CmVuZG9iagoKNiAwIG9iago8PC9MZW5ndGggMTEyL0ZpbHRlci9GbGF0ZURlY29kZT4+CnN0cmVhbQqvU+BX/fdMcUHISJ6xBxvoD46EF+UjOXk8dRmYCUCr4FzrFkyTfrEBRLh0BH0IX6KZo0Lju9xSMR5mcLtb1Jv+PrzfJSdlUNw0gzCuPvexmvhsnQs8Z6R4XFAc3ZMKrV3krXbcxiFAwXxN7kkJw1WvCmVuZHN0cmVhbQplbmRvYmoKCnhyZWYKMCA3CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAxNiAwMDAwMCBuIAowMDAwMDAwMDYyIDAwMDAwIG4gCjAwMDAwMDAxMTQgMDAwMDAgbiAKMDAwMDAwMDE1NSAwMDAwMCBuIAowMDAwMDAwMjYyIDAwMDAwIG4gCjAwMDAwMDAzNTEgMDAwMDAgbiAKCnRyYWlsZXIKPDwvU2l6ZSA3L1Jvb3QgMSAwIFIvSURbPDEwQzJCQTdDMUJDMjkyQzI4Q0MzQkJDMzk4QzI5Q0MzPjxBNUZCQkExRjk0RDMzQjI3OUMzNzhDMUVFNTgzREQwOD5dL0VuY3J5cHQ8PC9GaWx0ZXIvU3RhbmRhcmQvUiA2L1YgNS9MZW5ndGggMjU2L1AgLTQvRW5jcnlwdE1ldGFkYXRhIHRydWUvU3RtRi9TdGRDRi9TdHJGL1N0ZENGL0NGPDwvU3RkQ0Y8PC9BdXRoRXZlbnQvRG9jT3Blbi9DRk0vQUVTVjMvTGVuZ3RoIDMyPj4+Pi9PPEJCNTkwRUJCM0JBNkVEMDM5Njk3NkFDREFGRjA1RTYwMTgyQkRCNjM4NzZBRDZEMThEMzFBOTFBRUQxQ0Y0NTRBRjAwRkEzQTE2OEVGNjZGNDcyRjBCM0ZDMjkxNTI1MT4vVTxEQjUyQTY0OEYyNDkwQjg5MjFBNkQ3RkI3ODA4NzZDQTI1OEJEQUZCNEYwNTU0QzBFNEFCQzAxMDU1QjVEQkZCRUMyODNERjMyQzQ4QjkwMTdDNzU5NUUzOTREQjdGRTg+L09FPEZBQjBBMDFGNEZGRjU0OEMzRDYxNjRCNDhBNTBFREQ3MjBFRDMzQzZFMTQyRDVGNjZCNUUxNUI5OTc2ODVDMjQ+L1VFPDE3RkEwM0NDQTM5RkY1MTRFNzU2OTdDMEFCMjY4NTY0ODgzREM3MzdDOTlCRkVBNjM0MkREMkVCNEEwQzRDMkM+L1Blcm1zPEEzRUMyNTM2RDkyRTRDNzcxRDc2MzA3NEFDRDcxOTdBPj4+Pj4Kc3RhcnR4cmVmCjUzMgolJUVPRgo=","base64");
const upload=(name,buffer)=>({name,mimeType:"application/pdf",buffer});
const api=async(key,body)=>{
 const response=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const data=await response.json();assert(response.ok,JSON.stringify(data));return data;
};
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const posts=[];
 if(built)page.on("request",req=>{if(req.method()==="POST"&&new URL(req.url()).pathname.startsWith("/api/"))posts.push(req.url());});
 await page.goto(origin.href);
 const dialog=page.getByRole("dialog",{name:"Import resume"});
 const before=await api("workspace",{});
 // A custom glyph named A can draw a square. Its extracted label does not establish an editable font.
 const type3=pdf(base.map((obj,i)=>i===3?
   "<< /Type /Font /Subtype /Type3 /FontBBox [0 0 600 700] /FontMatrix [.001 0 0 .001 0 0] /CharProcs << /A 8 0 R >> /Encoding << /Type /Encoding /Differences [65 /A] >> /FirstChar 65 /LastChar 65 /Widths [600] /Resources << >> >>":
   i===4?content("BT /F1 12 Tf 36 720 Td (AAAA) Tj ET"):obj).concat(content("600 0 0 0 600 700 d1 0 0 600 600 re f")));
 await openImportReview(page,upload("custom-glyphs.pdf",type3));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await openImportDetails(dialog);
 await dialog.getByText("Type 3 text uses custom glyph drawings",{exact:true}).waitFor({timeout:15000});
 assert.equal(await dialog.getByLabel(/Use exact-name bundled source faces/).count(),0);
 await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
 const embeddedFile=process.env.RESUME_PDF_EMBEDDED_SOURCE;
 const embedded=Boolean(embeddedFile);
 // The handcrafted nonembedded Helvetica document cannot prove exact glyph colors.
 // When an embedded case is available, first establish a negative review on the old source.
 if(embedded){
   await openImportReview(page,upload("nonembedded-source.pdf",source));
   await dialog.getByRole("button",{name:"Read and review"}).click();
 await openImportDetails(dialog);
   await dialog.getByRole("button",{name:"Review source grouping (7 rows)"}).waitFor({timeout:60000});
   assert.equal(await dialog.getByLabel(/Use measured uniform source text colors/).count(),0,"Unembedded color must not be guessed");
   assert.equal(await dialog.getByLabel(/Use exact-name bundled source faces/).count(),0);
   await dialog.getByLabel("Font for editable draft").selectOption("Inter");
   await dialog.getByText("Warning: Editable PDF source review",{exact:true}).waitFor();
   await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
   assert.equal((await api("workspace",{})).drafts.length,before.drafts.length);
 }
 await openImportReview(page,upload(embedded?"embedded-review.pdf":"independent-source.pdf",embedded?readFileSync(embeddedFile):source));

 await dialog.getByRole("button",{name:"Read and review"}).click();
 await openImportDetails(dialog);
 const group=dialog.getByRole("button",{name:"Review source grouping (7 rows)"});
 await group.waitFor({timeout:60000});await group.click();
 await dialog.getByLabel("Synthetic Name",{exact:true}).selectOption("header");
 await dialog.getByLabel("Experience",{exact:true}).selectOption("experience-heading");
 await dialog.getByLabel("Fictional Studio",{exact:true}).selectOption("employer");
 await dialog.getByLabel("Platform Engineer",{exact:true}).selectOption("role");
 const accept=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
 const attach=dialog.getByRole("button",{name:"Attach date 2021-2024 to role"});
 await attach.waitFor(); await accept.check();await attach.click();
 assert.equal(await accept.isChecked(),false);
 const measured=dialog.getByLabel(/Use measured source text sizes/);await measured.check();
 const paper=dialog.getByLabel("Use detected source paper: Letter");if(await paper.count())await paper.check();
 const colors=dialog.getByLabel(/Use measured uniform source text colors/);
 if(embedded){
   await colors.waitFor({timeout:60000});assert.equal(await colors.isChecked(),false);await colors.check();
   await dialog.getByRole("button",{name:/Review observed font mappings/}).click();
   await dialog.getByText(/Exact local PostScript face name/).first().waitFor();
   const exact=dialog.getByLabel(/Use exact-name bundled source faces/);
   await exact.waitFor();assert.equal(await exact.isChecked(),false);
   await exact.check();await dialog.getByLabel("Font for editable draft").selectOption("Noto Sans");
   assert.equal(await exact.isChecked(),false,"font override invalidates prior exact-face consent");
   await exact.check();
   await dialog.getByText("Warning: Detected source decorations",{exact:true}).waitFor();
 }else{
   assert.equal(await colors.count(),0,"Nonembedded glyph color not verified");
   await dialog.getByLabel("Font for editable draft").selectOption("Inter");
   const options=dialog.getByRole("button",{name:/Review observed font mappings/});
   if(await options.count()){
     await options.click();
     await dialog.getByText(/Sans-serif substitute by family name only|Unknown font; use the selected fallback/).first().waitFor();
   }
   await dialog.getByText("Warning: Editable PDF source review",{exact:true}).waitFor();
 }
 const sheet=dialog.locator(".resume-sheet").first();
 const red=sheet.getByText("Measured red text",{exact:true});
 const expectedRed=await red.evaluate(el=>getComputedStyle(el).color);
 if(embedded)assert.equal(expectedRed,"rgb(204, 0, 0)");else assert.notEqual(expectedRed,"rgb(204, 0, 0)");
 assert.equal(await sheet.getByRole("link",{name:"Linked label"}).getAttribute("href"),"https://example.test/evidence");
 assert.equal(await sheet.locator(".sheet-dates").innerText(),"2021-2024");
 const title=await sheet.getByText("Platform Engineer",{exact:true}).boundingBox(),date=await sheet.locator(".sheet-dates").boundingBox();
 assert(date.x>title.x+title.width,"separate right date");
 assert.equal((await api("workspace",{})).drafts.length,before.drafts.length,"review does not save");
 const candidate=built?await observedPreview(dialog):null;
 await accept.check();await dialog.getByRole("button",{name:"Create imported resume"}).click();await dialog.waitFor({state:"hidden",timeout:60000});
 await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
 if(built){
   const proof=await assertGuestPreview(page,candidate,posts);
   assert.equal(proof[0].width,816,"Letter intrinsic page width");
   assert(proof.flatMap(p=>p.blocks).some(n=>n.date==="2021-2024"));
   assert(proof.flatMap(p=>p.blocks).some(n=>n.text==="Measured red text"&&n.color===expectedRed));
   assert(proof.flatMap(p=>p.blocks).some(n=>n.links.some(link=>link.href==="https://example.test/evidence")));
   assert.equal((await api("workspace",{})).drafts.length,before.drafts.length);
 }else{
 const id=new URL(page.url()).pathname.split("/").at(-1);
 const {draft}=await api("resume_preview",{id,revision:1});
 const role=draft.children.find(n=>n.type==="section").children[0].children[0];
 // The original empty import dialog/file-picker path at main has the same exact
 // saved title: PDF.js emits a standalone one-character blank over the 385.967pt
 // title-to-date gutter in the nonembedded synthetic PDF. Existing extraction
 // preserves that run, and native fidelity deliberately retains role trailing
 // blanks. Keep exact text and run evidence, not a trimmed string comparison.
 assert.equal(role.text,"Platform Engineer ");
 assert.deepEqual(role.richText.map(run=>run.text),["Platform Engineer"," "]);
 assert.equal(role.dates,"2021-2024");
 assert.equal(draft.design.paper,"Letter");assert.equal(draft.design.font,embedded?"Noto Sans":"Inter");
 assert.equal(draft.children[0].typography.size,22);
 assert.equal(role.children.find(n=>n.text==="Measured red text").typography.color,embedded?"#cc0000":undefined);
 assert.equal(role.children.find(n=>n.text==="Linked label").richText[0].href,"https://example.test/evidence");
 assert.equal(JSON.stringify(draft).includes("visualEvidence"),false);
 assert.equal(JSON.stringify(draft).includes("bbox"),false);
 await page.reload();await page.locator(".resume-sheet").getByText("Measured red text",{exact:true}).first().waitFor();
 const again=(await api("resume_preview",{id,revision:1})).draft;assert.deepEqual(again,draft);
 }
 // Negative documents: block creation and preserve owner workspace.
 await page.goto(new URL("/resumes",origin).href);
 for(const [name,bytes,pattern] of [["malformed.pdf",Buffer.from("%PDF-1.4\ninvalid"),/PDF|Invalid/i],["image-only.pdf",imageOnly,/OCR|image-only/i],["locked.pdf",encrypted,/password|encrypted/i]]){
  await openImportReview(page,upload(name,bytes));
  await dialog.getByRole("button",{name:"Read and review"}).click();
  const blocked=dialog.locator(".transfer-finding[data-state='blocked']").filter({hasText:pattern});
  await blocked.waitFor({timeout:60000});
  assert.equal(await dialog.getByRole("button",{name:"Create imported resume"}).count(),0);
  await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
 }
 assert.equal((await api("workspace",{})).drafts.length,before.drafts.length+(built?0:1));
 if(process.env.RESUME_PDF_MIXED_SOURCE){
   // Optional independently generated fictional embedded-face fixture (not copied into repo).
   await openImportReview(page,upload("mixed-embedded.pdf",readFileSync(process.env.RESUME_PDF_MIXED_SOURCE)));
   await dialog.getByRole("button",{name:"Read and review"}).click();
 await openImportDetails(dialog);
   const marks=dialog.getByLabel(/Use verified mixed source emphasis/);
   await marks.waitFor({timeout:60000});assert.equal(await marks.isChecked(),false);
   await accept.check();await marks.check();assert.equal(await accept.isChecked(),false);
   const mixed=dialog.locator(".resume-sheet").first();
   assert.equal(await mixed.getByRole("link",{name:"linked"}).getAttribute("href"),"https://example.test/mixed");
   const mixedCandidate=built?await observedPreview(dialog):null;
   await accept.check();await dialog.getByRole("button",{name:"Create imported resume"}).click();
   await dialog.waitFor({state:"hidden",timeout:60000});await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
   if(built){
     const proof=await assertGuestPreview(page,mixedCandidate,posts);
     const blocks=proof.flatMap(p=>p.blocks);
     assert.equal(blocks.map(b=>b.text).join(""),"A linked word");
     assert(blocks.some(b=>b.links.some(link=>link.href==="https://example.test/mixed"&&link.text==="linked")));
     assert(blocks.some(b=>b.marks.some(mark=>["STRONG","B"].includes(mark.tag)&&mark.text==="linked")));
     assert(blocks.some(b=>b.marks.some(mark=>["EM","I"].includes(mark.tag)&&mark.text.includes("word"))));
     assert.equal((await api("workspace",{})).drafts.length,before.drafts.length);
   }else{
   const mixedId=new URL(page.url()).pathname.split("/").at(-1);
   const result=(await api("resume_preview",{id:mixedId,revision:1})).draft;
   const runs=result.children.flatMap(n=>n.richText??[]);
   assert.equal(runs.map(r=>r.text).join(""),"A linked word");
   assert(runs.some(r=>r.text==="linked"&&r.bold&&r.href==="https://example.test/mixed"));
   assert(runs.some(r=>r.text.includes("word")&&r.italic));
   }
   console.log("Independent embedded mixed face opt-in: text and link exact; bold and italic "+(built?"verified in-memory":"saved at verified revision")+".");
 }

 // Verify one-click Apply all detected applies verified proposals, keeps footer
 // inside viewport, and still requires explicit user confirmation before save.
 await page.goto(new URL("/resumes",origin).href);
 await openImportReview(page,upload(embedded?"embedded-apply-all.pdf":"apply-all.pdf",embedded?readFileSync(embeddedFile):source));
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await openImportDetails(dialog);
 const applyAll=dialog.getByRole("button",{name:"Apply all detected",exact:true});
 await applyAll.waitFor({timeout:60000});
 await applyAll.click();
 await page.waitForFunction(()=>{
  const btn=[...document.querySelectorAll('[role="dialog"] button')].find(b=>b.textContent?.trim()==="Apply all detected");
  return btn&&btn.hasAttribute("disabled");
 },{timeout:60000});
 assert.equal(await dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations").isChecked(),false);
 const quickSheet=dialog.locator(".resume-sheet").first();
 assert.equal(await quickSheet.locator(".sheet-dates").innerText(),"2021-2024");
 const createBtnBox=await dialog.getByRole("button",{name:"Create imported resume"}).boundingBox();
 const vp=page.viewportSize();
 assert.ok(createBtnBox&&vp&&createBtnBox.y+createBtnBox.height<=vp.height+1,"Create imported resume button must stay visible inside viewport");
 await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
 await dialog.waitFor({state:"hidden"});

 console.log("Independent PDF source: "+(embedded?"verified embedded color, exact font, local decorations":"nonembedded font/color fallback without guessed marks")+", measured text sizes, paper, explicit grouped date, safe linked label, Apply all detected, "+(built?"exact verified in-memory guest preview, no writes":"exact owner save/reload")+". Malformed, encrypted and image-only blocked.");
}finally{await browser.close();}
