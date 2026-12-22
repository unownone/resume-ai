import {prepareEditorPdf} from "./editor-export-helpers.mjs";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
const origin=new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const stream=[
 "BT /F1 12 Tf 35 720 Td (Experience) Tj ET",
 "BT /F1 10 Tf 35 695 Td (Fictional Studio) Tj ET",
 "BT /F1 11 Tf 35 670 Td (Platform Engineer) Tj ET",
 "BT /F1 9 Tf 510 670 Td (2021-2024) Tj ET",
].join("\n");
const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
let pdf="%PDF-1.4\n",offsets=[];objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`;});const xref=pdf.length;pdf+="xref\n0 6\n0000000000 65535 f \n"+offsets.map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1024},acceptDownloads:true});await page.goto(origin.href);
 await page.getByRole("button",{name:"Import resume",exact:true}).click();const dialog=page.getByRole("dialog",{name:"Import resume"});
 await dialog.getByLabel("Resume file").setInputFiles({name:"independent-role-date.pdf",mimeType:"application/pdf",buffer:Buffer.from(pdf)});
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await dialog.getByRole("button",{name:"Review source grouping (4 rows)"}).click();
 const attach=dialog.getByRole("button",{name:"Attach date 2021-2024 to role"});
 assert.equal(await attach.count(),0);
 await dialog.getByLabel("Experience",{exact:true}).selectOption("experience-heading");
 await dialog.getByLabel("Fictional Studio",{exact:true}).selectOption("employer");
 await dialog.getByLabel("Platform Engineer",{exact:false}).selectOption("role");
 await attach.waitFor();
 const consent=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
 await consent.check();await attach.click();
 assert.equal(await consent.isChecked(),false);
 const sheet=dialog.locator(".resume-sheet").first();const roles=sheet.locator(".sheet-dates");
 assert.equal(await roles.innerText(),"2021-2024");
 const box=await roles.boundingBox();const title=await sheet.getByText("Platform Engineer",{exact:true}).boundingBox();assert(box.x>title.x+title.width/2);
 await dialog.getByRole("button",{name:"Restore separate date 2021-2024"}).click();
 assert.equal(await roles.count(),0);await attach.click();
 await consent.check();await dialog.getByRole("button",{name:"Create imported resume"}).click();await dialog.waitFor({state:"hidden",timeout:60000});
 await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
 const id=new URL(page.url()).pathname.split("/").at(-1);
 const r=await fetch(new URL("/api/resume_preview",origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify({id,revision:1})});
 const d=(await r.json()).draft;const role=d.children[0].children[0].children[0];assert.equal(role.text.trim(),"Platform Engineer");assert.equal(role.dates,"2021-2024");assert.equal(JSON.stringify(d.children).match(/2021-2024/g).length,1);
 const temp=mkdtempSync(join(tmpdir(),"resume-date-export-"));
 try{
   await prepareEditorPdf(page);
   const link=page.getByRole("link",{name:"Download again"});await link.waitFor({timeout:90000});
   const href=await link.getAttribute("href");assert.match(href,/^blob:/u);
   const bytes=Buffer.from(await page.evaluate(async url=>Array.from(new Uint8Array(await(await fetch(url)).arrayBuffer())),href));
   const path=join(temp,"role-date.pdf");writeFileSync(path,bytes);
   const text=execFileSync("pdftotext",["-layout",path,"-"],{encoding:"utf8"});
   assert.match(text,/Platform Engineer[ \t]+2021-2024/u);
   assert.equal(text.match(/2021-2024/g).length,1);
 }finally{rmSync(temp,{recursive:true,force:true});}
 console.log("Independent PDF role and date pair: no inference until user classification and attachment, restore and reattach, exact saved separate date rendered right.");
}finally{await browser.close();}
