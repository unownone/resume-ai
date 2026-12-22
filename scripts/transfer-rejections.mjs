// Negative browser gate: trusted fictional controls only. Never executes native input.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createHash } from "node:crypto";
import { readFileSync,writeFileSync,existsSync } from "node:fs";
import { resolve,join } from "node:path";
const dir=resolve(process.env.TRANSFER_REJECTIONS_DIR);
assert(!existsSync(join(dir,"manifest.json")),"Use a fresh rejection directory");
const origin=new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const ref=file=>({path:file,sha256:createHash("sha256").update(readFileSync(join(dir,file))).digest("hex")});
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const workspace=async()=>{
 const response=await fetch(new URL("/api/workspace",origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:"{}"});
 assert(response.ok);return response.json();
};
const manifest={schemaVersion:1,dpi:96,rgb_tolerance:0,cases:[],rejections:[]};
const failures=[];
try{
 for(const [kind,file,expected] of [
   ["missing-required-asset","missing-required-source.zip",/Required TeX source content could not be recovered|Missing source content/],
   ["hostile-archive","hostile-traversal.zip",/unsafe|invalid|traversal|path/i],
 ]){
  const page=await browser.newPage({viewport:{width:1440,height:1024}});
  let writes=0;
  page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname==="/api/draft_save")writes++});
  try{
   const before=(await workspace()).drafts;
   await page.goto(new URL("/resumes",origin).href);
   await page.getByRole("button",{name:"Import resume",exact:true}).click();
   const dialog=page.getByRole("dialog",{name:"Import resume"});
   await dialog.getByLabel("Resume file").setInputFiles(join(dir,file));
   await dialog.getByRole("button",{name:"Read and review"}).click();
   await dialog.getByText("Blocked: Could not continue",{exact:true}).waitFor({timeout:30000});
   const reason=await dialog.innerText();
   assert.match(reason,expected);
   assert.equal(await dialog.getByRole("button",{name:"Create imported resume"}).count(),0);
   assert.equal(writes,0);
   assert.deepEqual((await workspace()).drafts,before);
   await dialog.screenshot({path:join(dir,kind+".png")});
   const name=kind+".json";
   // Only browser parsing ran; no native render is invoked in this script.
   writeFileSync(join(dir,name),JSON.stringify({kind,blocked:true,saved_revision:null,native_execution_count:0,reason},null,2));
   manifest.rejections.push({kind,source_input:ref(file),report:ref(name)});
  }catch(error){failures.push({kind,error:String(error)})}
  finally{await page.close()}
 }
 writeFileSync(join(dir,"manifest.json"),JSON.stringify(manifest,null,2));
 writeFileSync(join(dir,"failures.json"),JSON.stringify(failures,null,2));
 if(failures.length)process.exitCode=1;
}finally{await browser.close()}
