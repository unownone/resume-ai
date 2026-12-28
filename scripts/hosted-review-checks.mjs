// Browser contract tests: intercept every hosted endpoint. No provider calls.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import {mkdirSync} from "node:fs";
import {join} from "node:path";
import { reviewLensHash } from "../web/hosted-review-api.ts";
import { currentReviewRevisionHash } from "../web/review-binding.ts";
import { reviewResume, QUALITY_DIMENSIONS } from "../server/review-engine.ts";
const base=new URL(process.env.BASE_URL);assert(["127.0.0.1","localhost","[::1]"].includes(base.hostname));
const wsResponse=await fetch(new URL("/api/workspace",base),{method:"POST",headers:{Authorization:"Bearer dev","Content-Type":"application/json",Origin:base.origin},body:"{}"});
assert(wsResponse.ok);const ws=await wsResponse.json(),draft=ws.drafts[0];assert(draft);const sourceHash=await currentReviewRevisionHash(draft);
const walk=nodes=>nodes.flatMap(n=>[n,...walk(n.children??[])]),node=walk(draft.children).find(n=>n.type==="bullet"&&n.text.trim());assert(node);
const hash="a".repeat(64),now=()=>Date.now(),rst=()=>now()+600000;
const evidence={blockId:node.id,start:0,end:node.text.length,quote:node.text};
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
try{
 const ctx=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:"reduce"});
 let phase="disabled",calls=[],request=null,activeId="",starts=0;
 await ctx.route("**/api/reviews/**",async route=>{
  assert.equal(new URL(route.request().url()).origin,base.origin);assert.equal(route.request().method(),"POST");
  const action=new URL(route.request().url()).pathname.split("/").at(-1),body=route.request().postDataJSON();calls.push({action,body});
  const reply=(x,status=200)=>route.fulfill({status,json:x});
  if(phase==="disabled")return reply({enabled:false,error:"HOSTED_REVIEW_DISABLED"},503);
  if(new URL(route.request().url()).pathname.endsWith("/feedback/list"))return reply({available:true,items:[]});
  if(action==="usage")return reply({balance:{available:5,reserved:0,committed:0},resetAt:rst(),dailyLimit:5});
  if(action==="quote"){
   assert.equal(body.consent,true);assert.deepEqual(body.target,{id:draft.id,revision:draft.revision});assert(body.idempotencyKey.length>=16);
   if(phase==="reconnect"&&request){assert.equal(body.idempotencyKey,request.idempotencyKey);return reply({quoteDigest:hash,expiresAt:now()+120000,cost:0,available:4,status:"replay",jobId:activeId,jobStatus:"committed",resetAt:rst(),provider:"jev",model:"jev-1.16.0",rubric:"2.0.0-draft"})}
   request=body;return reply({quoteDigest:hash,expiresAt:now()+120000,cost:1,available:5,status:"new",resetAt:rst(),provider:"jev",model:"jev-1.16.0",rubric:"2.0.0-draft"});
  }
  if(action==="start"){starts++;assert.equal(body.idempotencyKey,request.idempotencyKey);assert.equal(body.quoteDigest,hash);assert(body.expiresAt>now());activeId="rj_00000000-0000-4000-8000-"+String(starts).padStart(12,"0");
   if(phase==="disconnect")return route.abort("failed");
   return reply({jobId:activeId,status:"reserved",balance:{available:4,reserved:1,committed:0},resetAt:rst()})}
  assert.equal(body.jobId,activeId);
  if(action==="cancel"){phase="released";return reply({jobId:activeId,status:"released",releaseReason:"cancelled",balance:{available:5,reserved:0,committed:0},resetAt:rst()})}
  if(phase==="cancel")return reply({jobId:activeId,status:"reserved",balance:{available:4,reserved:1,committed:0},resetAt:rst()});
  if(phase==="released")return reply({jobId:activeId,status:"released",releaseReason:"cancelled",balance:{available:5,reserved:0,committed:0},resetAt:rst()});
  assert.equal(action,"status");
  const job=request.job&&{hash:await reviewLensHash(request.job),criteria:request.job.criteria.map(c=>({...c,text:request.job.text.slice(c.start,c.end),mandatory:c.dimension==="mandatory_requirements"}))};
  const result=await reviewResume({revision:{id:draft.id+":"+draft.revision,hash:sourceHash,blocks:[{id:node.id,section:"work",text:node.text,visible:true}]},...(job?{job}:{})},{
   async evaluateQuality(){return {providerId:"jev",modelId:"jev-1.16.0",quality:QUALITY_DIMENSIONS.map(d=>({id:d.id,rating:3,evidence:[evidence]}))}},
   async evaluateMatch(){return {providerId:"jev",modelId:"jev-1.16.0",match:job.criteria.map(c=>({id:c.id,rating:3,evidence:[evidence]}))}}
  });
  assert.equal(result.status,"complete");
  return reply({jobId:activeId,status:"committed",result:{...result,verified:true,providerMode:"hosted",promptVersion:"test-fixture",providerUsage:{inputTokens:10,outputTokens:2,requests:job?2:1,estimatedUsdMicros:1,billedUsdMicros:null,rateDigest:hash}},balance:{available:4,reserved:0,committed:1},resetAt:rst()});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(90000);
 async function capture(name,target=page){const dir=process.env.REVIEW_SCREENSHOT_DIR;if(!dir)return;mkdirSync(dir,{recursive:true});await target.evaluate(()=>{const caption=document.createElement("div");caption.id="synthetic-review-caption";caption.textContent="SYNTHETIC SERVER RESPONSE — NOT A REAL EVALUATION";Object.assign(caption.style,{position:"fixed",left:"4px",top:"4px",zIndex:"2147483647",background:"#222",color:"white",padding:"5px 8px",font:"11px system-ui"});document.body.append(caption)});await target.screenshot({path:join(dir,name+".png"),animations:"disabled"});await target.locator("#synthetic-review-caption").evaluate(e=>e.remove())}
 await page.goto(new URL("/resumes/"+draft.id,base).href,{waitUntil:"domcontentloaded",timeout:90000});
 const open=page.getByRole("button",{name:"Review",exact:true});await open.click();
 const desktop=page.getByRole("complementary",{name:"Resume review"});await desktop.getByRole("button",{name:"Hosted review →"}).click();
 assert.equal(calls.length,0);const consent=()=>desktop.getByRole("checkbox",{name:/I consent/});
 assert(await desktop.getByRole("button",{name:"Get review quote"}).isDisabled());
 await consent().check();await desktop.getByRole("button",{name:"Get review quote"}).click();
 await desktop.getByText(/Hosted Jev reviews are not available yet/).waitFor();assert.deepEqual(calls.map(c=>c.action),["quote"]);assert.equal(starts,0);
 await desktop.getByRole("button",{name:"Discard this request"}).click();
 phase="successful";await desktop.getByRole("button",{name:"Check credits"}).click();await desktop.getByText("5/5 credits left").waitFor();
 await desktop.getByRole("checkbox",{name:"Include job match"}).check();
 const text="About the company\nFictional company\nRequirements\n- TypeScript\nAdditional Skills\n- Docker";
 await desktop.getByRole("textbox",{name:"Job description"}).fill(text);await desktop.getByRole("button",{name:"Find source criteria"}).click();await desktop.getByRole("button",{name:/Review source criteria/}).click();
 await desktop.getByRole("checkbox",{name:"TypeScript",exact:true}).check();await desktop.getByRole("checkbox",{name:"Docker",exact:true}).check();
 await consent().check();await desktop.getByRole("button",{name:"Get review quote"}).click();
 await desktop.getByRole("button",{name:"Start review · 1 credit"}).waitFor();
 assert.deepEqual(request.job.criteria.map(c=>[text.slice(c.start,c.end),c.dimension]),[["TypeScript","mandatory_requirements"],["Docker","preferred_differentiators"]]);assert.equal(starts,0);
 await desktop.getByRole("button",{name:"Start review · 1 credit"}).click();await desktop.getByText("Hosted result",{exact:true}).waitFor();assert.equal(starts,1);
 assert.equal(await desktop.getByText("4/5 credits left",{exact:true}).count(),1);assert.equal(await desktop.getByText("1 credit used",{exact:true}).count(),1);
 assert.equal(await desktop.getByRole("group",{name:"Resume quality"}).locator(".destiny-metric-value").count(),1);assert.equal(await desktop.getByRole("group",{name:"Job match"}).locator(".destiny-metric-value").count(),1);await desktop.getByRole("article",{name:"Selected verified evidence"}).getByText(node.text,{exact:true}).waitFor();assert.equal(await desktop.getByRole("article",{name:"Selected verified evidence"}).getByRole("button",{name:"Go to block"}).count(),1);await capture("hosted-verified-fixture-desktop");
 await desktop.getByRole("button",{name:"Close inspector"}).click();await desktop.waitFor({state:"hidden"});
 let breakdownFont;
 for(const width of [390,320]){await page.setViewportSize({width,height:900});await open.click();const sheet=page.getByRole("dialog",{name:"Resume review"});await sheet.getByText("Hosted result",{exact:true}).waitFor();const b=await sheet.boundingBox();assert(b.width<=width+1&&b.height<=721);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert(await sheet.locator('[data-slot="inspector-body"]').evaluate(e=>e.scrollWidth<=e.clientWidth+1));const selected=sheet.getByRole("article",{name:"Selected verified evidence"});await selected.waitFor();const excerpt=await selected.boundingBox(),scroll=await sheet.locator('[data-slot="inspector-body"]').boundingBox();assert(excerpt.y<scroll.y+scroll.height,"Selected evidence begins above the fixed footer");const triggerMetrics=await sheet.locator('.review-score-grid [data-slot="accordion-trigger"]').evaluateAll(buttons=>buttons.map(button=>{const node=Array.from(button.childNodes).find(n=>n.nodeType===3&&n.textContent.trim()==="Breakdown");if(!node)throw Error("Breakdown text missing");const range=document.createRange();range.selectNodeContents(node);return {lines:range.getClientRects().length,font:parseFloat(getComputedStyle(button).fontSize),overflow:button.scrollWidth-button.clientWidth,height:button.getBoundingClientRect().height}}));assert.equal(triggerMetrics.length,2);assert(triggerMetrics.every(m=>m.lines===1&&m.overflow<=1&&m.height>=44));if(width===390)breakdownFont=triggerMetrics.map(m=>m.font);else assert.deepEqual(triggerMetrics.map(m=>m.font),breakdownFont);await capture("hosted-verified-fixture-mobile-"+width);await sheet.getByRole("button",{name:"Close inspector"}).click();await sheet.waitFor({state:"hidden"});}
 await page.setViewportSize({width:1280,height:900});await open.click();await desktop.getByRole("button",{name:"New hosted review"}).click();
 phase="cancel";await consent().check();await desktop.getByRole("button",{name:"Get review quote"}).click();await desktop.getByRole("button",{name:"Start review · 1 credit"}).click();await desktop.getByRole("button",{name:"Cancel review"}).click();await desktop.getByText(/Review released \(cancelled\)/).waitFor();assert.equal(await desktop.getByText("5/5 credits left").count(),1);
 await desktop.getByRole("button",{name:"New hosted review"}).click();phase="disconnect";
 await consent().check();await desktop.getByRole("button",{name:"Get review quote"}).click();await desktop.getByRole("button",{name:"Start review · 1 credit"}).click();await desktop.getByText(/Could not verify the review state/).waitFor();
 const previous=request.idempotencyKey;phase="reconnect";const priorStarts=starts;
 await page.reload();await open.click();await desktop.getByRole("button",{name:"Hosted review →"}).click();
 await desktop.getByRole("button",{name:"Resume / refresh quote"}).click();await desktop.getByText("Hosted result",{exact:true}).waitFor();assert.equal(request.idempotencyKey,previous);assert.equal(starts,priorStarts);
 assert.equal(await desktop.getByText("Cached review · no additional charge").count(),1);
 await desktop.getByRole("button",{name:"Close inspector"}).click();await desktop.waitFor({state:"hidden"});
 const bullet=page.getByRole("textbox",{name:"Bullet",exact:true}).first();await bullet.fill("Unsaved fictional edit.");
 await open.click();await desktop.getByText("Stale · previous revision",{exact:true}).waitFor();await desktop.getByRole("button",{name:"New hosted review"}).click();
 await consent().check();assert(await desktop.getByRole("button",{name:"Get review quote"}).isDisabled());
 await desktop.getByRole("checkbox",{name:/Review last saved/}).check();await consent().check();assert(await desktop.getByRole("button",{name:"Get review quote"}).isEnabled());
 await desktop.getByRole("button",{name:"Close inspector"}).click();
 const guest=await browser.newContext({viewport:{width:390,height:900}});const guestPage=await guest.newPage();let guestCalls=[];let guestEnabled=false;await guest.route("**/api/reviews/guest/**",async r=>{const action=new URL(r.request().url()).pathname.split("/").at(-1);guestCalls.push({action,body:r.request().postDataJSON()});if(!guestEnabled)return r.fulfill({status:503,json:{error:"HOSTED_REVIEW_DISABLED"}});if(action==="session")return r.fulfill({json:{balance:{available:1,reserved:0,committed:0},trialLimit:1,resetAt:null}});if(action==="quote")return r.fulfill({json:{cost:1,available:1,resetAt:null,provider:"jev",model:"jev-1.16.0",rubric:"2.0.0-draft",status:"new",quoteDigest:hash,expiresAt:now()+120000}});if(action==="start")return r.fulfill({json:{jobId:"rj_00000000-0000-4000-8000-000000000001",status:"reserved",balance:{available:0,reserved:1,committed:0},resetAt:null}});if(action==="cancel")return r.fulfill({json:{jobId:"rj_00000000-0000-4000-8000-000000000001",status:"released",balance:{available:1,reserved:0,committed:0},resetAt:null}});throw Error("Unexpected guest action "+action)});
 await guestPage.goto(new URL("/resumes/new?guest-test",base).href);const create=guestPage.getByRole("dialog",{name:"New draft"});await create.getByRole("textbox",{name:"Name"}).fill("Fictional guest");await create.getByRole("button",{name:"Create draft"}).click();await guestPage.getByRole("button",{name:"Review",exact:true}).click();const mobile=guestPage.getByRole("dialog",{name:"Resume review"});await mobile.getByRole("button",{name:"Hosted review →"}).click();const guestConsent=mobile.getByRole("checkbox",{name:/I agree to a 30-day trial cookie/});await mobile.getByRole("button",{name:"Get guest quote"}).waitFor();assert(await mobile.getByRole("button",{name:"Get guest quote"}).isDisabled());assert.equal(guestCalls.length,0,"Guest endpoints stay untouched before consent");await guestConsent.check();await mobile.getByRole("button",{name:"Get guest quote"}).click();await mobile.getByText(/Guest reviews are currently unavailable/).waitFor();assert.deepEqual(guestCalls.map(x=>x.action),["session"]);assert.equal(guestCalls[0].body.consent,true);await capture("guest-trial-disabled-after-consent",guestPage);
 guestEnabled=true;await guestConsent.uncheck();assert(await mobile.getByRole("button",{name:"Get guest quote"}).isDisabled());await guestConsent.check();await mobile.getByRole("button",{name:"Get guest quote"}).click();await mobile.getByRole("button",{name:"Start guest review"}).waitFor();assert.deepEqual(guestCalls.map(x=>x.action),["session","session","quote"]);assert.equal(guestCalls[1].body.consent,true);await capture("guest-trial-consent-quote",guestPage);await mobile.getByRole("button",{name:"Start guest review"}).click();await mobile.getByRole("button",{name:"Cancel review"}).waitFor();assert.deepEqual(guestCalls.map(x=>x.action),["session","session","quote","start"]);await mobile.getByRole("button",{name:"Cancel review"}).click();await mobile.getByRole("group",{name:"Resume quality"}).getByText("Trial released",{exact:true}).waitFor();await mobile.getByRole("group",{name:"Job match"}).getByText("Trial released",{exact:true}).waitFor();assert.deepEqual(guestCalls.map(x=>x.action),["session","session","quote","start","cancel"]);await capture("guest-trial-released",guestPage);
 console.log("Hosted UI synthetic browser: explicit consent, disabled gate, quote, two verified scores, credit dial, phone bounds, cancel, reconnect without duplicate start, guest gate passed.");
}finally{await browser.close()}
