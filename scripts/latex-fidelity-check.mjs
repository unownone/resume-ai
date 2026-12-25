// Explicit native comparison of the actual selected editor PDF and portable ZIP downloads.
// Uses fictional content only. Run with scripts/ci-browser.mjs latex-fidelity-check.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import { exportTrigger, exportDialog, selectFormat, setDisclosure } from "./export-dialog-helpers.mjs";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5287");
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const out = resolve(process.env.LATEX_FIDELITY_DIR || "/tmp/resume-ai-latex-fidelity");
mkdirSync(out,{recursive:true});
const bullet=(id,text)=>({id,type:"bullet",text});
const jobs=[
 ["beacon","Beacon Commerce","Platform Engineer","2023–2026",[
  "Designed a Go event ingestion service used by billing and payments teams, with consumer lag alerts and documented backpressure handling for peak traffic.",
  "Reduced retries during routine deployments by implementing idempotent message processing and adding integration tests around duplicate events.",
  "Coordinated the migration of subscription records to a versioned schema while keeping existing clients compatible and producing reconciliation reports.",
  "Maintained dashboards for reliability metrics and documented incident reviews with clear ownership and rollback procedures.",
  "Implemented a replay tool to inspect failed messages, verify downstream invariants and recover without altering valid financial records.",
  "Presented architecture tradeoffs in technical reviews and mentored teammates on full-stack debugging practices.",
 ]],
 ["cedar","Cedar Research","Software Engineer","2020–2023",[
  "Developed a TypeScript application for customer operations, providing accessible search, filtering and keyboard shortcuts for frequently used workflows.",
  "Built a PostgreSQL query layer with transaction boundaries and validated migration scripts against representative synthetic data.",
  "Designed and maintained a REST API, implemented request validation and added client-facing error responses to satisfy contract tests.",
  "Set up component stories and end-to-end tests to catch layout regressions and make releases easier to review.",
  "Documented local development, service dependencies and troubleshooting steps for onboarding engineers.",
  "Collaborated with product designers on the reporting interface and verified cross-browser behavior before each rollout.",
 ]],
 ["ash","Ash Digital","Associate Engineer","2018–2020",[
  "Built reusable frontend components for a regional scheduling platform and tested responsive behavior across desktop and mobile devices.",
  "Introduced structured logging to simplify diagnosis of failed jobs, with a small dashboard for support engineers.",
  "Improved an internal command-line tool to validate configuration, including detailed error messages for unsupported inputs.",
  "Created database fixtures and smoke tests to verify the most important customer interactions.",
 ]],
];
const design={font:"Noto Sans",size:10,gap:7,margin:11,paper:"A4",align:"left",color:"#9c243a",typography:{date:{italic:true}}};
const children=[
 {id:"name",type:"header",text:"Alex Mercer"},
 {id:"contact",type:"contact",text:"[Portfolio](https://example.test/portfolio) · [Code](https://example.test/code)"},
 {id:"summary",type:"paragraph",text:"Backend-focused engineer with eight years of experience delivering dependable software products and improving platform operations."},
 {id:"experience",type:"section",kind:"experience",text:"Experience",typography:{color:"#000000"},children:jobs.map(([id,employer,title,dates,bullets])=>({id,type:"experience",text:employer,children:[{
  id:id+"-role",type:"role",text:title,dates,children:[{id:id+"-list",type:"list",text:"",children:bullets.map((text,i)=>bullet(id+"-bullet-"+i,text))}]
 }]}))},
 {id:"selected-skills",type:"section",text:"Skills",children:[
  {id:"skills",type:"paragraph",text:"Go, TypeScript, PostgreSQL, Kafka, Kubernetes, distributed systems, integration testing, observability, and accessible web applications."},
  {id:"links",type:"paragraph",text:"José reviewed [API notes](https://example.test/notes?a=1&b=2) and [operating guide](https://example.test/guide): 50% & more."},
 ]},
 {id:"education",type:"section",text:"Education",children:[{id:"degree",type:"paragraph",text:"B.Sc. Computer Science, Example College"}]},
 {id:"excluded-projects",type:"section",text:"Unselected projects",children:[{id:"omitted",type:"paragraph",text:"Excluded synthetic draft note."}]},
];
const api=async(key,body)=>{const response=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await response.json();assert(response.ok,JSON.stringify(data));return data};
const workspace=await api("workspace",{});
const name="Portable native comparison fixture";
const saved=await api("draft_save",{name,folderId:workspace.folders[0].id,design,children});
const draft=saved.drafts.find(d=>d.name===name);
const ids=["experience","selected-skills","education"];
const selected=selectResumeExport(draft,{format:"pdf",sectionIds:ids,includeContact:true,includeLinks:true,includeImages:false});
writeFileSync(resolve(out,"selected.json"),JSON.stringify({revision:draft.revision,...selected},null,2));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
try{
 const page=await browser.newPage({viewport:{width:1860,height:1350},deviceScaleFactor:1,acceptDownloads:true,reducedMotion:"reduce",colorScheme:"light"});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(new URL("/resumes/"+draft.id,origin).href);
 await page.getByText("Saved · Rev "+draft.revision,{exact:true}).waitFor();
 await exportTrigger(page).click();
 const dialog=exportDialog(page);
 await setDisclosure(dialog,"Customize");
 await dialog.getByRole("checkbox",{name:"Unselected projects",exact:true}).uncheck();
 await dialog.getByRole("checkbox",{name:"Portrait",exact:true}).uncheck();
 await setDisclosure(dialog,"Preview selected content");
 const selector=".resume-export-preview .preview-frame";
 await dialog.locator(selector+" .sheet-block").first().waitFor();
 await page.evaluate(()=>document.fonts.ready);
 await dialog.locator(".resume-export-preview").getByText("Excluded synthetic draft note.",{exact:true}).count().then(n=>assert.equal(n,0));
 await page.addStyleTag({content:`
 .shell [data-slot="responsive-action-dialog"] { width: 1120px !important; max-width: calc(100vw - 40px) !important; }
 .resume-export-preview .preview-frame {width: ${210*96/25.4}px !important;height: ${297*96/25.4}px !important; margin-block-end:25px!important;}
 .resume-export-preview .preview-frame .resume-sheet {transform:none!important;}
 .resume-export-preview .sheet-block {outline:none!important;box-shadow:none!important;}
 .resume-export-preview .sheet-copy{display:none!important;}
 `});
 await page.evaluate(()=>document.fonts.ready);
 const frames=dialog.locator(selector);
 const count=await frames.count();
 const dom=await frames.evaluateAll(els=>els.map(f=>{
 const s=f.querySelector(".resume-sheet"),r=s.getBoundingClientRect();return {size:[r.width*72/96,r.height*72/96],text:s.innerText,links:[...s.querySelectorAll("a[href]")].map(a=>a.getAttribute("href"))};
 }));
 for(let i=0;i<count;i++){
   const sheet=frames.nth(i).locator(".resume-sheet");
   await sheet.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));
   // Align the screenshot viewport to a whole CSS pixel, without rescaling/cropping paper.
   const transform=await sheet.evaluate(el=>{
     const old=el.style.getPropertyValue("transform"),priority=el.style.getPropertyPriority("transform"),r=el.getBoundingClientRect();
     el.style.setProperty("transform",`translate(${Math.ceil(r.x)-r.x}px,${Math.ceil(r.y)-r.y}px)`,"important");
     return [old,priority];
   });
   await sheet.screenshot({path:resolve(out,`preview-${i+1}.png`),animations:"disabled",timeout:60000});
   await sheet.evaluate((el,[value,priority])=>el.style.setProperty("transform",value,priority),transform);
 }
 writeFileSync(resolve(out,"preview.json"),JSON.stringify({revision:draft.revision,pages:dom},null,2));
 const pdfLink=dialog.getByRole("link",{name:"Download PDF",exact:true});await pdfLink.waitFor({timeout:90_000});
 const pdf=page.waitForEvent("download");await pdfLink.click({noWaitAfter:true});await(await pdf).saveAs(resolve(out,"editor.pdf"));
 assert.equal(readFileSync(resolve(out,"editor.pdf")).subarray(0,5).toString(),"%PDF-");
 await selectFormat(dialog,"latex");
 const font=dialog.getByRole("checkbox",{name:"Include licensed fonts",exact:true});
 if(await font.count())await font.check();
 const zipLink=dialog.getByRole("link",{name:"Download LaTeX ZIP",exact:true});await zipLink.waitFor({timeout:90_000});
 const zip=page.waitForEvent("download");await zipLink.click({noWaitAfter:true});await(await zip).saveAs(resolve(out,"project.zip"));
 assert.equal(readFileSync(resolve(out,"project.zip")).readUInt32LE(0),0x04034b50);
 assert.equal(errors.length,0,errors.join("\n"));
 console.log("Selected editor/PDF/ZIP downloads captured at revision",draft.revision,"preview pages",count);
}finally{await browser.close();}
