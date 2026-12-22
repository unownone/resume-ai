import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
const origin = new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const line = "A fictional paragraph starts here and uses enough words to reach the right margin before it continues with";
const stream = [
  "BT /F1 10 Tf 44 700 Td ("+line+") Tj ET",
  "BT /F1 10 Tf 44 688 Td (the final continuation words.) Tj ET",
  "BT /F1 12 Tf 44 660 Td (Independent Heading) Tj ET",
].join("\n");
const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
let pdf="%PDF-1.4\n",offsets=[];objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`;});const xref=pdf.length;pdf+="xref\n0 6\n0000000000 65535 f \n"+offsets.map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
const external = process.env.RESUME_CONTINUATION_PDF;
const buffer = external ? readFileSync(external) : Buffer.from(pdf);
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1024}});await page.goto(origin.href);
 await page.getByRole("button",{name:"Import resume",exact:true}).click();const dialog=page.getByRole("dialog",{name:"Import resume"});
 await dialog.getByLabel("Resume file").setInputFiles({name:"fictional-continuations.pdf",mimeType:"application/pdf",buffer});
 await dialog.getByRole("button",{name:"Read and review"}).click();
 const group=dialog.getByRole("button",{name:/Review source grouping/});
 await group.waitFor({timeout:90000});
 const initialRows=Number((await group.innerText()).match(/\((\d+) rows\)/u)[1]);
 const preservePaper=dialog.getByLabel(/Use detected source paper:/);if(await preservePaper.count())await preservePaper.check();
 const preview=dialog.locator(".preview-scroll .resume-sheet");
 await preview.first().waitFor();
 await page.evaluate(()=>document.fonts.ready);
 const pageCountBefore=await preview.count();
 // Read-only candidate, prior to explicit user decisions.
 const visibleText=async()=> (await preview.locator(".sheet-block").allTextContents()).join(" ").replace(/\s+/gu," ").trim();
 const before=await visibleText();
 const linksBefore=await preview.locator("a[href]").evaluateAll(links=>[...new Set(links.map(a=>a.getAttribute("href")))].sort());
 const wraps=dialog.getByRole("button",{name:/Review source line wraps/});
 await wraps.waitFor({timeout:10000});await wraps.click();
 const join=dialog.getByRole("button",{name:"Join source lines",exact:true});
 const restore=dialog.getByRole("button",{name:"Restore source lines",exact:true});
 const consent=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
 const count=await join.count();assert(count>=1);
 assert.equal(await restore.count(),0);
 await consent.check();await join.first().click();assert.equal(await consent.isChecked(),false);
 assert.equal(Number((await group.innerText()).match(/\((\d+) rows\)/u)[1]),initialRows-1);
 await restore.first().click();assert.equal(await restore.count(),0);
 assert.equal(Number((await group.innerText()).match(/\((\d+) rows\)/u)[1]),initialRows);
 assert.equal(await visibleText(),before);
 let joined=0;
 while(await join.count()){await join.first().click();joined++}
 const pageCountAfter=await preview.count();
 const after=await visibleText();
 assert.equal(after,before,"joining line wraps may only change whitespace/layout");
 assert.deepEqual(await preview.locator("a[href]").evaluateAll(links=>[...new Set(links.map(a=>a.getAttribute("href")))].sort()),linksBefore);
 await consent.check();await dialog.getByRole("button",{name:"Create imported resume"}).click();await dialog.waitFor({state:"hidden",timeout:60000});await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
 const id=new URL(page.url()).pathname.split("/").at(-1);
 const response=await fetch(new URL("/api/resume_preview",origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify({id,revision:1})});
 assert(response.ok);
 const draft=(await response.json()).draft;
 assert.equal(draft.children.length,initialRows-joined);
 assert.equal(draft.children.map(row=>row.text).join(" ").replace(/\s+/gu," ").trim(),before);
 assert.deepEqual([...new Set(draft.children.flatMap(row=>row.richText??[]).flatMap(run=>run.href?[run.href]:[]))].sort(),linksBefore);
 if(!external)assert.match(draft.children[0].text,/with the final continuation words\./u);
 console.log("Independent PDF source wraps: "+initialRows+" → "+draft.children.length+" editable rows ("+joined+" explicit joins); "+pageCountBefore+" → "+pageCountAfter+" preview pages. Exact normalized text preserved, reversible, saved revision verified.");
}finally{await browser.close();}
