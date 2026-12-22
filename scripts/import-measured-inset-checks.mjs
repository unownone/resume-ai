import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const origin=new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
// Independently authored 2-page Letter PDF with an arbitrary common observed
// text start. It has no margin metadata; one row is intentionally indented.
function sourcePdf(){
  const x=12.25*72/25.4;
  const stream=page=>Array.from({length:6},(_,i)=>`BT /F1 10 Tf ${x+(i===5?15:0)} ${700-i*22} Td (Page ${page} fictional aligned text row ${i}) Tj ET`).join("\n");
  const p=(s,n)=>`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents ${n} 0 R >>`;
  const content=s=>`<< /Length ${s.length} >>\nstream\n${s}\nendstream`;
  const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",p(1,6),p(2,7),"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",content(stream(1)),content(stream(2))];
  let pdf="%PDF-1.4\n",offsets=[];
  objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`;});
  const xref=pdf.length;
  pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1024}});
  await page.goto(origin.href);
  await page.getByRole("button",{name:"Import resume",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Import resume"});
  await dialog.getByLabel("Resume file").setInputFiles({name:"measured-inset.pdf",mimeType:"application/pdf",buffer:sourcePdf()});
  await dialog.getByRole("button",{name:"Read and review"}).click();
  const check=dialog.getByLabel("Use observed left text inset: 12.25 mm");
  await check.waitFor({timeout:60000});
  assert.equal(await check.isChecked(),false);
  const sheet=dialog.locator(".resume-sheet").first();
  await sheet.waitFor();
  const padding=loc=>loc.evaluate(el=>{const c=getComputedStyle(el);return [c.paddingTop,c.paddingRight,c.paddingBottom,c.paddingLeft].map(parseFloat);});
  const before=await padding(sheet);
  const agree=dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
  const create=dialog.getByRole("button",{name:"Create imported resume"});
  await agree.check();
  await check.check();
  assert.equal(await create.isDisabled(),true);
  const measured=await padding(sheet);
  assert(Math.abs(measured[3]-12.25*96/25.4)<.03);
  assert.deepEqual(measured.slice(0,3),before.slice(0,3));
  // A new source grouping requires a fresh opt-in.
  const grouping=dialog.getByRole("button",{name:"Review source grouping (12 rows)"});
  await grouping.click();
  await dialog.getByRole("button",{name:"Move row up",exact:true}).last().click();
  assert.equal(await check.isChecked(),false);
  assert.deepEqual(await padding(sheet),before);
  await grouping.click();
  await check.check();
  const adjust=dialog.getByLabel("Left inset (mm)");
  await adjust.fill("99");
  await agree.check();
  assert.equal(await create.isDisabled(),true);
  await adjust.fill("13.75");
  assert.equal(await create.isDisabled(),true);
  const adjusted=await padding(sheet);
  assert(Math.abs(adjusted[3]-13.75*96/25.4)<.03);
  assert.deepEqual(adjusted.slice(0,3),before.slice(0,3));
  await agree.check();
  await create.click();
  await dialog.waitFor({state:"hidden",timeout:60000});
  await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
  const id=new URL(page.url()).pathname.split("/").at(-1);
  const response=await fetch(new URL("/api/resume_preview",origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify({id,revision:1})});
  const d=(await response.json()).draft;
  assert(d);
  assert.equal(d.design.marginLeft,13.75);
  assert.equal(d.design.marginTop,undefined);
  assert.equal(d.design.marginRight,undefined);
  assert.equal(d.design.marginBottom,undefined);
  const savedSheet=page.locator(".preview-frame .resume-sheet").first();
  await savedSheet.waitFor();
  assert.deepEqual(await padding(savedSheet),adjusted);
  console.log("Observed 12.25mm left text inset: default-off, correction reset, invalid adjustment blocked, explicit 13.75mm saved; other edges unchanged.");
}finally{await browser.close();}
