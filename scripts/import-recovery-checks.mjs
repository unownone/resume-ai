import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin=new URL(process.env.BASE_URL||"http://127.0.0.1:5271");
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const upload=(name,text)=>({name,mimeType:"application/x-tex",buffer:Buffer.from(text)});
async function api(key,body){
 const res=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const data=await res.json();assert(res.ok,JSON.stringify(data));return data;
}
try{
 for(const width of [320,390]){
  const page=await browser.newPage({viewport:{width,height:850}});
  const writes=[];
  page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname==="/api/draft_save")writes.push(r.url())});
  await page.goto(origin.href);
  await page.getByRole("button",{name:"Import resume",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Import resume"});
  await dialog.getByLabel("Resume file").setInputFiles(upload("main.tex",String.raw`\documentclass{article}
\begin{document}
\section{Experience}
\input{parts/body}
\end{document}`));
  await dialog.getByRole("button",{name:"Read and review"}).click();
  await dialog.getByText("Missing source content",{exact:false}).waitFor();
  assert.equal(await dialog.getByRole("button",{name:"Create imported resume"}).count(),0);
  assert.equal(await dialog.getByLabel("Add missing project files").inputValue(),"parts/body.tex");
  await dialog.getByLabel("File for selected path").setInputFiles(upload("body.tex","Recovered fictional experience."));
  await dialog.getByRole("button",{name:"Remove",exact:true}).waitFor();
  await dialog.getByRole("button",{name:"Retry read"}).click();
  await dialog.getByRole("button",{name:"Show candidate preview",exact:true}).click({timeout:30000});
  await dialog.locator(".resume-sheet").getByText("Recovered fictional experience.",{exact:true}).waitFor({timeout:30000});
  await dialog.getByRole("button",{name:"Hide candidate preview",exact:true}).click();
  assert.equal(writes.length,0,"file recovery and review stays local");
  assert.equal(await dialog.getByText("Missing source content",{exact:false}).count(),0);
  await dialog.getByLabel("Resume name").fill("Recovered "+width);
  await dialog.getByLabel("I reviewed the original values, proposed changes and remaining limitations").check();
  const geometry=await dialog.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth}));
  assert(geometry.scrollWidth<=geometry.width+1,"mobile dialog horizontal overflow");
  await dialog.getByRole("button",{name:"Create imported resume"}).click();
  await dialog.waitFor({state:"hidden",timeout:30000});
  await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
  const saved=(await api("workspace",{})).drafts.find(d=>d.name==="Recovered "+width);
  assert.equal(saved.children[0].children[0].text,"Recovered fictional experience.");
  await page.getByRole("button",{name:"Import resume",exact:true}).waitFor();
  const mobileImport=await page.getByRole("button",{name:"Import resume",exact:true}).boundingBox();
  assert(mobileImport&&mobileImport.width>=44&&mobileImport.height>=44,"mobile import tap target");
  const top=await page.locator(".shell .top").evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,title:el.querySelector(".name").getBoundingClientRect().width}));
  assert(top.scrollWidth<=top.width+1,"mobile toolbar overflow");
  assert(top.title>=35,"mobile toolbar has space for a resume title");
  if(process.env.RESUME_REVIEW_PROOF_DIR)await page.screenshot({path:process.env.RESUME_REVIEW_PROOF_DIR+"/recovered-editor-"+width+".png"});
  await page.close();
 }
 console.log("Mobile TeX import: blocked missing content, exact local asset recovery, verified save, 320/390 tap target and title layout.");
}finally{await browser.close();}
