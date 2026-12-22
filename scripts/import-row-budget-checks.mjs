import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { IMPORT_LIMITS } from "../packages/domain/import-limits.ts";

function makePdf(count){
 const stream=(start,end)=>Array.from({length:end-start},(_,i)=>`BT /F1 9 Tf 36 ${756-i*13} Td (Synthetic evidence row ${String(start+i+1).padStart(3,"0")}) Tj ET`).join("\n");
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
 const kids=[];
 for(let start=0;start<count;start+=45){
  const page=objects.length+1,content=page+1,s=stream(start,Math.min(count,start+45));kids.push(page+" 0 R");
  objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`,
    `<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
 }
 objects[1]=`<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;
 let pdf="%PDF-1.4\n",offsets=[];
 objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`;});
 const xref=pdf.length;pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
 return Buffer.from(pdf);
}
const origin=new URL(process.env.BASE_URL);assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const fixture=process.env.ROW_BUDGET_SOURCE_PDF;
const count=72;
const input=fixture?readFileSync(fixture):makePdf(count);
const expected=fixture?execFileSync("pdftotext",["-raw",fixture,"-"],{encoding:"utf8"}):Array.from({length:count},(_,i)=>"Synthetic evidence row "+String(i+1).padStart(3,"0")).join("\n");
const chars=text=>Array.from(text.normalize("NFKC").replace(/\s/gu,"")).sort().join("");
const flatten=nodes=>nodes.flatMap(n=>[n.text,...(n.dates?[n.dates]:[]),...(n.children?flatten(n.children):[])]);
async function api(key,body){
 const response=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const data=await response.json();assert(response.ok,JSON.stringify(data));return data;
}
try{
 const page=await browser.newPage({viewport:{width:1440,height:1024}});
 const saves=[];page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname==="/api/draft_save")saves.push(r)});
 await page.goto(origin.href);
 await page.getByRole("button",{name:"Import resume",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Import resume"});
 await dialog.getByLabel("Resume file").setInputFiles({name:"over-budget.pdf",mimeType:"application/pdf",buffer:makePdf(IMPORT_LIMITS.rows+1)});
 await dialog.getByRole("button",{name:"Read and review"}).click();
 await dialog.getByText(new RegExp("exceeds the "+IMPORT_LIMITS.rows+"-row staging limit")).waitFor({timeout:60000});
 assert.equal(await dialog.getByRole("button",{name:"Create imported resume"}).count(),0);
 assert.equal(saves.length,0,"over-budget extraction must not persist partial rows");
 await dialog.getByLabel("Resume file").setInputFiles({name:"dense-row-budget.pdf",mimeType:"application/pdf",buffer:input});
 await dialog.getByRole("button",{name:"Read and review"}).click();
 const grouping=dialog.getByRole("button",{name:/Review source grouping \(\d+ rows\)/});
 await grouping.waitFor({timeout:60000});
 const rows=Number((await grouping.innerText()).match(/\((\d+) rows\)/)[1]);
 assert(rows>60&&rows<=IMPORT_LIMITS.rows,"dense PDF passed the previous row cap");
 await dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations").check();
 await dialog.getByRole("button",{name:"Create imported resume"}).click();
 await dialog.waitFor({state:"hidden",timeout:60000});
 await page.getByText("Imported revision 1 · content and preview verified.",{exact:true}).waitFor({timeout:60000});
 const saved=(await api("workspace",{})).drafts.find(d=>d.name==="dense-row-budget");
 assert(saved && saved.revision===1);
 assert.equal(saved.children.length,rows,"no invented group or dropped row");
 const actual=flatten(saved.children).join("\n");
 // Source stream order and layout are separate fidelity gates. Character-multiset
 // equality checks completeness independent of text-run or column segmentation.
 assert.equal(chars(actual),chars(expected),"source text completeness (whitespace normalized; order not claimed)");
 if(!fixture)assert.equal(actual,expected,"synthetic flat row ordering");
 assert.equal(saves.length,1);
 console.log(JSON.stringify({source:fixture?"independent-fictional-10y":"generated-72-row",rows,sourceNonspace:chars(expected).length,savedNonspace:chars(actual).length,overBudgetRejected:true,revision:saved.revision}));
}finally{await browser.close();}
