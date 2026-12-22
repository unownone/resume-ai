import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chromium} from "playwright-core";
const origin=new URL(process.env.BASE_URL);assert(origin.hostname==="127.0.0.1");
const stream=["BT /F1 10 Tf 44 700 Td (First measured paragraph with a source baseline.) Tj ET","BT /F1 10 Tf 44 686 Td (Second measured paragraph with a source baseline.) Tj ET","BT /F1 10 Tf 44 672 Td (Third measured paragraph with a source baseline.) Tj ET"].join("\n");
const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
let pdf="%PDF-1.4\n",offsets=[];objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`;});const xref=pdf.length;pdf+="xref\n0 6\n0000000000 65535 f \n"+offsets.map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
const external=process.env.RESUME_SPACING_PDF;
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1024},acceptDownloads:true});await page.goto(origin.href);
 const api=async(key,body)=>{
   const response=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
   const data=await response.json();assert(response.ok,JSON.stringify(data));return data;
 };
 let input=external?readFileSync(external):undefined;
 if(!external){
   // Independently handcrafted nonembedded Type1 source must decline when the
   // parser cannot recover a verified source face. This is a rejection test,
   // not a positive fixture for the narrowed source-face contract.
   await page.getByRole("button",{name:"Import resume",exact:true}).click();
   const unsupported=page.getByRole("dialog",{name:"Import resume"});
   await unsupported.getByLabel("Resume file").setInputFiles({name:"unverified-source-face.pdf",mimeType:"application/pdf",buffer:Buffer.from(pdf)});
   await unsupported.getByRole("button",{name:"Read and review"}).click();
   const sourceSizes=unsupported.getByLabel(/Use measured source text sizes/);await sourceSizes.waitFor({timeout:90000});await sourceSizes.check();
   await unsupported.getByRole("button",{name:"Review measured source spacing",exact:true}).click();
   await unsupported.getByText("No adjacent rows met the measured spacing safeguards.",{exact:true}).waitFor();
   await unsupported.getByRole("button",{name:"Cancel",exact:true}).click();
   const workspace=await api("workspace",{});
   const state=await api("draft_save",{name:"Fictional embedded spacing source",folderId:workspace.folders[0].id,design:{...workspace.templates[0].design,paper:"Letter"},children:[
     {id:"a",type:"paragraph",text:"First measured paragraph with a source baseline.",typography:{font:"Inter",weight:400,size:10,lineHeight:1.2,spaceBefore:0}},
     {id:"b",type:"paragraph",text:"Second measured paragraph with a source baseline.",typography:{font:"Inter",weight:400,size:10,lineHeight:1.2,spaceBefore:2}},
     {id:"c",type:"paragraph",text:"Third measured paragraph with a source baseline.",typography:{font:"Inter",weight:400,size:10,lineHeight:1.2,spaceBefore:2}},
   ]});
   const draft=state.drafts.find(d=>d.name==="Fictional embedded spacing source");
   await page.goto(new URL("/resumes/"+draft.id,origin).href);
   await page.getByRole("button",{name:"Export",exact:true}).click();
   const sheet=page.getByRole("dialog",{name:"Export resume"});
   const received=page.waitForEvent("download");
   await sheet.getByRole("button",{name:"Download PDF",exact:true}).click();
   input=readFileSync(await(await received).path());
   await page.goto(new URL("/resumes",origin).href);
 }
 await page.getByRole("button",{name:"Import resume",exact:true}).click();const dialog=page.getByRole("dialog",{name:"Import resume"});
 await dialog.getByLabel("Resume file").setInputFiles({name:"fictional-spacing.pdf",mimeType:"application/pdf",buffer:input});
 await dialog.getByRole("button",{name:"Read and review"}).click();
 const sizes=dialog.getByLabel(/Use measured source text sizes/);
 await sizes.waitFor({timeout:90000});await sizes.check();
 const fonts=dialog.getByLabel(/Use exact-name bundled source faces/);if(await fonts.count())await fonts.check();
 const paper=dialog.getByLabel(/Use detected source paper:/);if(await paper.count())await paper.check();
 const measure=dialog.getByRole("button",{name:"Review measured source spacing",exact:true});await measure.click();
 const spacing=dialog.getByLabel(/Use reviewed source paragraph spacing/);await spacing.waitFor({timeout:60000});
 assert.equal(await spacing.isChecked(),false);
 const n=Number((await dialog.getByText(/Use reviewed source paragraph spacing \(\d+ rows\)/).innerText()).match(/\((\d+) rows\)/)[1]);assert(n>=1);console.log("Proposed "+n+" independently measured gaps in current candidate.");
 const nodes=()=>dialog.locator(".preview-scroll .sheet-block").allTextContents();
 const before=await nodes();const consent=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
 await consent.check();await spacing.check();assert.equal(await consent.isChecked(),false);
 if(!external){const pitch=await dialog.locator(".preview-scroll .sheet-block").evaluateAll(rows=>{const a=rows[0].getBoundingClientRect(),b=rows[1].getBoundingClientRect(),scale=rows[0].closest(".resume-sheet").getBoundingClientRect().width/rows[0].closest(".resume-sheet").offsetWidth;return (b.top-a.top)*.75/scale});assert(Math.abs(pitch-14)<.35,"Measured candidate pitch "+pitch+" pt");}assert.equal((await nodes()).join(" ").replace(/\s+/gu," ").trim(),before.join(" ").replace(/\s+/gu," ").trim());
 await spacing.uncheck();assert.equal((await nodes()).join(" ").replace(/\s+/gu," ").trim(),before.join(" ").replace(/\s+/gu," ").trim());await spacing.check();
 await consent.check();await dialog.getByRole("button",{name:"Create imported resume"}).click();await dialog.waitFor({state:"hidden",timeout:60000});await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
 const id=new URL(page.url()).pathname.split("/").at(-1);
 const response=await fetch(new URL("/api/resume_preview",origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify({id,revision:1})});
 assert(response.ok);const draft=(await response.json()).draft;
 const adjusted=draft.children.filter(n=>n.typography?.spaceBefore!==undefined);
 assert.equal(adjusted.length,n);assert(adjusted.every(n=>n.typography.spaceBefore>=0&&n.typography.spaceBefore<=80));
 assert.equal(draft.children.map(n=>n.text).join(" ").replace(/\s+/gu," ").trim(),before.join(" ").replace(/\s+/gu," ").trim());
 console.log("Reviewed exact source pitch on "+n+" unchanged adjacent rows, saved gaps "+adjusted.map(n=>n.typography.spaceBefore).join(", ")+" pt; exact candidate text retained.");
}finally{await browser.close();}
