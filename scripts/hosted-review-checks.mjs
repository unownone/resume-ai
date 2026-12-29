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
 let phase="disabled",calls=[],request=null,activeId="",starts=0,rejectedStarts=0;
 const feedback=new Map(),targets=new Map();const {blockId,start,end}=evidence,span={blockId,start,end};
 await ctx.route("**/api/reviews/**",async route=>{
  assert.equal(new URL(route.request().url()).origin,base.origin);assert.equal(route.request().method(),"POST");
  const action=new URL(route.request().url()).pathname.split("/").at(-1),body=route.request().postDataJSON();calls.push({action,body});
  const reply=(x,status=200)=>route.fulfill({status,json:x});
  if(phase==="disabled")return reply({enabled:false,error:"HOSTED_REVIEW_DISABLED"},503);
  const endpoint=new URL(route.request().url()).pathname;
  if(endpoint.endsWith("/feedback/list")){
   assert.equal(body.review.source,"hosted");assert.equal(body.review.id,activeId);
   const states=feedback.get(activeId)??{evidence:{span,ignored:false,eventId:null},suggestion:{span,suggestionId:"v1-impact",ignored:false,eventId:null}};
   return reply({available:true,items:states.evidence.eventId?[states.evidence]:[],...(body.suggestions?{suggestions:[states.suggestion]}:{})});
  }
  if(endpoint.endsWith("/feedback/action")){
   assert.equal(body.review.source,"hosted");assert.equal(body.review.id,activeId);assert.deepEqual(body.span,span);
   const states=feedback.get(activeId)??{evidence:{span,ignored:false,eventId:null},suggestion:{span,suggestionId:"v1-impact",ignored:false,eventId:null}};
   const key=body.suggestionId?"suggestion":"evidence";assert.equal(body.expectedEventId,states[key].eventId);
   states[key]={...states[key],ignored:body.action==="ignore",eventId:crypto.randomUUID()};feedback.set(activeId,states);
   return reply({state:states[key],replayed:false});
  }
  if(endpoint.endsWith("/feedback/tags")){
   assert.equal(body.review.source,"hosted");assert.equal(body.review.id,activeId);
   const before=targets.get(draft.id)??{targets:[],targetEventId:null};
   if(body.action==="targets"){assert.equal(body.expectedEventId,before.targetEventId);targets.set(draft.id,{targets:body.targets,targetEventId:crypto.randomUUID()});}
   else assert.equal(body.action,"list");
   return reply({available:true,...(targets.get(draft.id)??before),decisions:[]});
  }
  if(action==="usage")return reply({balance:{available:5,reserved:0,committed:0},resetAt:rst(),dailyLimit:5});
  if(action==="quote"){
   assert.equal(body.consent,true);assert.deepEqual(body.target,{id:draft.id,revision:draft.revision});assert(body.idempotencyKey.length>=16);
   if(phase==="reconnect"&&request){assert.equal(body.idempotencyKey,request.idempotencyKey);return reply({quoteDigest:hash,expiresAt:now()+120000,cost:0,available:4,status:"replay",jobId:activeId,jobStatus:"committed",resetAt:rst(),provider:"jev",model:"jev-1.16.0",rubric:"2.0.0-draft"})}
   request=body;return reply({quoteDigest:hash,expiresAt:phase==="expired"?now()-1:now()+120000,cost:1,available:phase==="insufficient"?0:5,status:"new",resetAt:rst(),provider:"jev",model:"jev-1.16.0",rubric:"2.0.0-draft"});
  }
  if(action==="start"){assert.equal(body.idempotencyKey,request.idempotencyKey);assert.equal(body.quoteDigest,hash);assert(body.expiresAt>now());if(phase==="expired-start"){rejectedStarts++;return reply({error:"QUOTE_EXPIRED_OR_CHANGED"},409)}if(phase==="auth-start")return reply({error:"AUTH_REQUIRED"},401);if(phase==="redirect-start")return route.fulfill({status:307,headers:{location:base.origin+"/api/reviews/should-not-follow"}});starts++;activeId="rj_00000000-0000-4000-8000-"+String(starts).padStart(12,"0");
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
 const desktop=page.getByRole("complementary",{name:"Resume review"});
 const review=()=>desktop.getByRole("button",{name:"Review · up to 1 credit",exact:true});
 await review().waitFor();assert.equal(calls.length,0);assert.equal(await desktop.getByRole("checkbox",{name:/I consent|I agree/}).count(),0);
 assert.equal(await desktop.getByRole("button",{name:/local evidence|import local|check evidence/i}).count(),0);
 await desktop.getByRole("textbox",{name:"Job description (optional)"}).fill(Array.from({length:129},(_,i)=>"Requirement "+i).join("\n"));
 await desktop.getByText(/Too many candidate lines/).waitFor();assert(await review().isDisabled());
 await desktop.getByRole("textbox",{name:"Job description (optional)"}).fill("   ");
 assert.equal(calls.length,0,"Opening and typing send no review data");
 await review().click();
 await desktop.getByText(/Hosted Jev reviews are not available yet/).waitFor();assert.deepEqual(calls.map(c=>c.action),["quote"]);assert.equal(starts,0);
 await desktop.getByRole("button",{name:"Back to review"}).click();
 phase="insufficient";await review().click();await desktop.getByText("No review credits available.").waitFor();assert.equal(starts,0);
 await desktop.getByRole("button",{name:"Back to review"}).click();
 phase="expired";await review().click();await desktop.getByText("Quote expired before starting. Review again.").waitFor();assert.equal(starts,0);
 await desktop.getByRole("button",{name:"Back to review"}).click();
 phase="expired-start";await review().click();await desktop.getByText(/quote changed or expired/i).waitFor();assert.equal(rejectedStarts,1);assert.equal(starts,0);
 await desktop.getByRole("button",{name:"Check review status"}).click();await desktop.getByText("No reservation was created. Review again.").waitFor();
 await desktop.getByRole("button",{name:"Back to review"}).click();assert.equal(rejectedStarts,1);
 phase="successful";await desktop.getByRole("button",{name:"Check credits"}).click();await desktop.getByText("5/5 credits left").waitFor();
 await review().click();await desktop.getByText("Hosted result",{exact:true}).waitFor();
 assert.equal(request.job,undefined,"Blank JD must omit the job member");assert.equal(starts,1);
 assert.equal(await desktop.getByRole("group",{name:"Job match"}).count(),0);assert.equal(await desktop.getByRole("group",{name:"Resume quality"}).locator(".destiny-metric-value").count(),1);
 await desktop.getByRole("button",{name:"New review",exact:true}).click();
 const text="About the company\nFictional company\nRequirements\n- TypeScript\nAdditional Skills\n- Docker";
 await desktop.getByRole("textbox",{name:"Job description (optional)"}).fill(text);
 await desktop.getByRole("button",{name:/Job criteria · 2 selected/}).click();
 assert(await desktop.getByRole("checkbox",{name:"TypeScript",exact:true}).isChecked());assert(await desktop.getByRole("checkbox",{name:"Docker",exact:true}).isChecked());
 const priorCalls=calls.length;await review().evaluate(el=>{el.click();el.click()});await desktop.getByText("Hosted result",{exact:true}).waitFor();
 assert.deepEqual(request.job.criteria.map(c=>[text.slice(c.start,c.end),c.dimension]),[["TypeScript","mandatory_requirements"],["Docker","preferred_differentiators"]]);
 assert.equal(starts,2);assert.deepEqual(calls.slice(priorCalls).filter(c=>c.action==="quote"||c.action==="start").map(c=>c.action),["quote","start"]);
 assert.equal(await desktop.getByText("4/5 credits left",{exact:true}).count(),1);assert.equal(await desktop.getByText("1 credit used",{exact:true}).count(),1);
 assert.equal(await desktop.getByRole("group",{name:"Resume quality"}).locator(".destiny-metric-value").count(),1);assert.equal(await desktop.getByRole("group",{name:"Job match"}).locator(".destiny-metric-value").count(),1);await desktop.getByRole("article",{name:"Selected verified evidence"}).getByText(node.text,{exact:true}).waitFor();assert.equal(await desktop.getByRole("article",{name:"Selected verified evidence"}).getByRole("button",{name:"Go to block"}).count(),1);await capture("hosted-verified-fixture-desktop");
 // Former local entry was removed, but verified hosted evidence/suggestions
 // and explicit owner targets still support the same private feedback tools.
 const suggestion=desktop.getByRole("button",{name:"Suggestions (1)"});await suggestion.click();
 await desktop.getByRole("button",{name:"Dismiss suggestion",exact:true}).click();
 await desktop.getByRole("button",{name:"Restore suggestion",exact:true}).waitFor();
 await desktop.getByRole("button",{name:"Restore suggestion",exact:true}).click();
 await desktop.getByRole("button",{name:"Dismiss suggestion",exact:true}).waitFor();await suggestion.click();
 const evidenceArticle=desktop.getByRole("article",{name:"Selected verified evidence"});
 await evidenceArticle.getByRole("button",{name:"Ignore evidence",exact:true}).click();
 await evidenceArticle.getByRole("button",{name:"Restore evidence",exact:true}).click();
 await evidenceArticle.getByRole("button",{name:"Ignore evidence",exact:true}).waitFor();
 const tags=desktop.getByRole("button",{name:"Skills and targets",exact:true});await tags.click();
 await desktop.getByRole("button",{name:"Edit targets",exact:true}).click();
 await desktop.getByRole("textbox",{name:"My targets",exact:true}).fill("Backend, SDE II");
 await desktop.getByRole("button",{name:"Save targets",exact:true}).click();
 await desktop.getByText("SDE II",{exact:true}).waitFor();await tags.click();await tags.click();
 await desktop.getByText("SDE II",{exact:true}).waitFor();await tags.click();
 assert.equal(starts,2,"Private feedback or tag edits never initiate review dispatch");

 await desktop.getByRole("button",{name:"Close inspector"}).click();await desktop.waitFor({state:"hidden"});
 let breakdownFont;
 for(const width of [390,320]){await page.setViewportSize({width,height:900});await open.click();const sheet=page.getByRole("dialog",{name:"Resume review"});await sheet.getByText("Hosted result",{exact:true}).waitFor();const b=await sheet.boundingBox();assert(b.width<=width+1&&b.height<=721);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert(await sheet.locator('[data-slot="inspector-body"]').evaluate(e=>e.scrollWidth<=e.clientWidth+1));const selected=sheet.getByRole("article",{name:"Selected verified evidence"});await selected.waitFor();const excerpt=await selected.boundingBox(),scroll=await sheet.locator('[data-slot="inspector-body"]').boundingBox();assert(excerpt.y<scroll.y+scroll.height,"Selected evidence begins above the fixed footer");const triggerMetrics=await sheet.locator('.review-score-grid [data-slot="accordion-trigger"]').evaluateAll(buttons=>buttons.map(button=>{const node=Array.from(button.childNodes).find(n=>n.nodeType===3&&n.textContent.trim()==="Breakdown");if(!node)throw Error("Breakdown text missing");const range=document.createRange();range.selectNodeContents(node);return {lines:range.getClientRects().length,font:parseFloat(getComputedStyle(button).fontSize),overflow:button.scrollWidth-button.clientWidth,height:button.getBoundingClientRect().height}}));assert.equal(triggerMetrics.length,2);assert(triggerMetrics.every(m=>m.lines===1&&m.overflow<=1&&m.height>=44));if(width===390)breakdownFont=triggerMetrics.map(m=>m.font);else assert.deepEqual(triggerMetrics.map(m=>m.font),breakdownFont);await capture("hosted-verified-fixture-mobile-"+width);await sheet.getByRole("button",{name:"Close inspector"}).click();await sheet.waitFor({state:"hidden"});}
 await page.setViewportSize({width:1280,height:900});await open.click();await desktop.getByRole("button",{name:"New review"}).click();
 phase="cancel";await review().click();await desktop.getByRole("button",{name:"Cancel review"}).click();await desktop.getByText(/Review released \(cancelled\)/).waitFor();assert.equal(await desktop.getByText("5/5 credits left").count(),1);
 await desktop.getByRole("button",{name:"New review"}).click();phase="disconnect";
 await review().click();await desktop.getByText(/Could not verify the review state/).waitFor();
 const previous=request.idempotencyKey;phase="unconfirmed";const priorStarts=starts;
 await page.reload();await open.click();
 await desktop.getByRole("button",{name:"Check review status"}).click();await desktop.getByText(/Reservation not confirmed/).waitFor();
 assert.equal(await desktop.getByRole("button",{name:"Back to review"}).count(),0);assert.equal(await review().count(),0);assert.equal(starts,priorStarts);
 phase="reconnect";await desktop.getByRole("button",{name:"Check review status"}).click();await desktop.getByText("Hosted result",{exact:true}).waitFor();assert.equal(request.idempotencyKey,previous);assert.equal(starts,priorStarts);
 assert.equal(await desktop.getByText("Cached review · no additional charge").count(),1);
 await desktop.getByRole("button",{name:"Close inspector"}).click();await desktop.waitFor({state:"hidden"});
 const bullet=page.getByRole("textbox",{name:"Bullet",exact:true}).first();await bullet.fill("Unsaved fictional edit.");
 await open.click();await desktop.getByText("Stale · previous revision",{exact:true}).waitFor();await desktop.getByRole("button",{name:"New review"}).click();
 const savedReview=desktop.getByRole("button",{name:/Review saved r.*up to 1 credit/});assert(await savedReview.isEnabled());await desktop.getByText(/unsaved edits are not included/).waitFor();
 await desktop.getByRole("button",{name:"Close inspector"}).click();
 const guest=await browser.newContext({viewport:{width:390,height:900}});const guestPage=await guest.newPage();let guestCalls=[];let guestEnabled=false,guestMode="normal";await guest.route("**/api/reviews/guest/**",async r=>{const action=new URL(r.request().url()).pathname.split("/").at(-1);guestCalls.push({action,body:r.request().postDataJSON()});if(!guestEnabled)return r.fulfill({status:503,json:{error:"HOSTED_REVIEW_DISABLED"}});if(action==="session")return r.fulfill({json:{balance:{available:1,reserved:0,committed:0},trialLimit:1,resetAt:null}});if(action==="quote")return r.fulfill({json:{cost:1,available:1,resetAt:null,provider:"jev",model:"jev-1.16.0",rubric:"2.0.0-draft",status:"new",quoteDigest:hash,expiresAt:now()+120000}});if(action==="start"){if(guestMode==="expired")return r.fulfill({status:409,json:{error:"QUOTE_EXPIRED_OR_CHANGED"}});if(guestMode==="lost")return r.abort("failed");return r.fulfill({json:{jobId:"rj_00000000-0000-4000-8000-000000000001",status:"reserved",balance:{available:0,reserved:1,committed:0},resetAt:null}})};if(action==="cancel")return r.fulfill({json:{jobId:"rj_00000000-0000-4000-8000-000000000001",status:"released",balance:{available:1,reserved:0,committed:0},resetAt:null}});throw Error("Unexpected guest action "+action)});
 await guestPage.goto(new URL("/resumes/new?guest-test",base).href);const create=guestPage.getByRole("dialog",{name:"New draft"});await create.getByRole("textbox",{name:"Name"}).fill("Fictional guest");await create.getByRole("button",{name:"Create draft"}).click();await guestPage.getByRole("button",{name:"Review",exact:true}).click();const mobile=guestPage.getByRole("dialog",{name:"Resume review"});const guestReview=mobile.getByRole("button",{name:"Review · free trial",exact:true});await guestReview.waitFor();await mobile.getByText(/30-day trial cookie/).waitFor();
 assert.equal(await mobile.getByRole("checkbox",{name:/I agree|I consent/}).count(),0);assert.equal(guestCalls.length,0);
 await guestReview.click();await mobile.getByText(/Guest reviews are currently unavailable/).waitFor();assert.deepEqual(guestCalls.map(x=>x.action),["session"]);assert.equal(guestCalls[0].body.consent,true);await capture("guest-trial-disabled-after-action",guestPage);
 guestEnabled=true;await guestReview.click();await mobile.getByRole("button",{name:"Cancel review"}).waitFor();assert.deepEqual(guestCalls.map(x=>x.action),["session","session","quote","start"]);assert.equal(guestCalls[2].body.job,undefined);assert.equal(guestCalls[2].body.idempotencyKey,guestCalls[3].body.idempotencyKey);assert.equal(guestCalls[1].body.consent,true);await mobile.getByRole("button",{name:"Cancel review"}).click();await mobile.getByRole("group",{name:"Resume quality"}).getByText("Trial released",{exact:true}).waitFor();assert.equal(await mobile.getByRole("group",{name:"Job match"}).count(),0);assert.deepEqual(guestCalls.map(x=>x.action),["session","session","quote","start","cancel"]);await capture("guest-trial-released",guestPage);
 await mobile.getByRole("button",{name:"New review",exact:true}).click();guestMode="expired";
 await guestReview.click();await mobile.getByText(/quote changed or expired before starting/i).waitFor();
 await mobile.getByRole("button",{name:"Check review status",exact:true}).click();await mobile.getByText("No reservation was created. Review again.").waitFor();
 await mobile.getByRole("button",{name:"Back to review",exact:true}).click();guestMode="lost";
 await guestReview.click();await mobile.getByText(/Could not verify the review/).waitFor();
 const guestStarts=guestCalls.filter(c=>c.action==="start").length;await mobile.getByRole("button",{name:"Check review status",exact:true}).click();await mobile.getByText(/Reservation not confirmed/).waitFor();
 assert.equal(await guestReview.count(),0);assert.equal(await mobile.getByRole("button",{name:"Back to review",exact:true}).count(),0);assert.equal(guestCalls.filter(c=>c.action==="start").length,guestStarts);

 for(const scenario of ["auth-start","redirect-start"]){
  phase=scenario;const transportPage=await ctx.newPage();transportPage.setDefaultTimeout(90000);
  const before=calls.length;await transportPage.goto(new URL("/resumes/"+draft.id,base).href,{waitUntil:"domcontentloaded",timeout:90000});
  await transportPage.getByRole("button",{name:"Review",exact:true}).click();
  const panel=transportPage.getByRole("complementary",{name:"Resume review"});
  await panel.getByRole("button",{name:"Review · up to 1 credit",exact:true}).click();
  await panel.getByRole("alert").waitFor();
  assert.deepEqual(calls.slice(before).filter(c=>["quote","start","should-not-follow"].includes(c.action)).map(c=>c.action),["quote","start"]);
  assert.equal(await panel.getByRole("button",{name:"Check review status",exact:true}).count(),1);
  assert.equal(await panel.getByRole("button",{name:"Back to review",exact:true}).count(),0);
  await transportPage.close();
 }
 console.log("Hosted UI synthetic browser: explicit one-click consent, disabled gate, quote/start, quality-only and two verified scores, credit dial, phone bounds, cancel, reconnect without duplicate start, guest gate passed.");
}finally{await browser.close()}
