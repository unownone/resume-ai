// Former local import UI is intentionally no longer offered. Preserve a
// compiled/dev negative regression; historical storage/API tests are retained
// separately (review-local-results, review-feedback, review-tags).
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin=new URL(process.env.BASE_URL);
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
 const built=process.env.RESUME_BUILT_UI==="1";
 let draft;
 if(!built){const response=await fetch(new URL("/api/workspace",origin),{method:"POST",headers:{Authorization:"Bearer dev","Content-Type":"application/json",Origin:origin.origin},body:"{}"});assert(response.ok);draft=(await response.json()).drafts[0];assert(draft)}
 for(const guest of built?[true]:[true,false]){
  const page=await browser.newPage({viewport:{width:390,height:900}});
  page.setDefaultTimeout(90000);const calls=[];const capabilities=[];
  await page.route("**/api/reviews/**",r=>{const req=r.request();if(new URL(req.url()).pathname==="/api/reviews/capability"){assert.equal(req.method(),"GET");assert.equal(req.postData(),null);assert.equal(req.headers().authorization,undefined);assert.equal(req.headers().cookie,undefined);capabilities.push(req.url());return r.continue()}calls.push(req.url());return r.abort()});
  if(guest){
   await page.goto(new URL("/resumes/new?guest-test",origin).href);
   const create=page.getByRole("dialog",{name:"New draft"});
   await create.getByRole("textbox",{name:"Name"}).fill("Synthetic guest");
   await create.getByRole("button",{name:"Create draft"}).click();
  }else await page.goto(new URL("/resumes/"+draft.id,origin).href);
  if(guest){
   await page.getByRole("button",{name:"Sign in to review",exact:true}).waitFor();
   assert.equal(await page.getByRole("dialog",{name:"Resume review"}).count(),0);
   assert.deepEqual(capabilities,[]);assert.deepEqual(calls,[]);
  }else{
   await page.getByRole("button",{name:"Review",exact:true}).click();
   const panel=page.getByRole("dialog",{name:"Resume review"});
   await panel.getByRole("button",{name:"Review unavailable",exact:true}).waitFor();
   assert.equal(await panel.getByRole("button",{name:/import local|local evidence|saved local|check evidence/i}).count(),0);
   assert.equal(await panel.locator('input[type="file"]').count(),0);
   assert.equal(await panel.getByRole("checkbox",{name:/I agree|I consent/}).count(),0);
   assert.equal(await panel.getByRole("button",{name:"History",exact:true}).count(),1);
   await panel.getByRole("textbox",{name:"Job description (optional)"}).fill("Requirements\n- TypeScript");
   await panel.getByRole("button",{name:/Job criteria · 1 selected/}).waitFor();
   assert.deepEqual(calls,[],"No source data or cookie request before review action");
   assert.equal(capabilities.length,1);
   assert(await panel.getByRole("button",{name:"Review unavailable",exact:true}).isDisabled());
  }
  await page.close();
 }
 console.log("Hosted-only product paths: "+(built?"production-built guest":"dev fixture guest and account")+", no local import/checker or pre-action data requests; guest login only, account reads one dark capability.");
}finally{await browser.close()}
