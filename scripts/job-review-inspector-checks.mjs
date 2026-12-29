// Real product guest flow; only fictional editor data, no hosted review or API mutations.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdirSync,readFileSync } from "node:fs";
import { join } from "node:path";
import { documentAction } from "./workspace-menu-helpers.mjs";
const origin = new URL(process.env.BASE_URL);
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROME, args:["--no-sandbox"] });
const output=process.env.REVIEW_SCREENSHOT_DIR;
if(output)mkdirSync(output,{recursive:true});
async function capture(page,name){if(output)await page.screenshot({path:join(output,name+".png"),animations:"disabled"});}
async function captureFixture(page,name){if(!output)return;await page.evaluate(()=>{const label=document.createElement("div");label.id="synthetic-history-caption";label.textContent="SYNTHETIC PRIVATE HISTORY FIXTURE — NOT A REAL REVIEW";Object.assign(label.style,{position:"fixed",left:"8px",top:"8px",zIndex:"2147483647",background:"#222",color:"white",padding:"6px 9px",font:"12px system-ui"});document.body.append(label)});await page.screenshot({path:join(output,name+".png"),animations:"disabled"});await page.locator("#synthetic-history-caption").evaluate(el=>el.remove());}
try {
 const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:"reduce",colorScheme:"light"});
 const page=await context.newPage();
 page.setDefaultTimeout(90000);
 const writes=[];
 page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/")&&r.method()!=="GET")writes.push(r.url())});
 await page.goto(new URL("/resumes/new?guest-test",origin).href,{waitUntil:"domcontentloaded",timeout:90000});
 const create=page.getByRole("dialog",{name:"New draft"});
 await create.getByRole("textbox",{name:"Name"}).fill("Fictional platform engineer");
 await create.getByRole("button",{name:"Create draft"}).click();
 await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
 await page.getByText("Guest draft",{exact:true}).waitFor();
 const evidence=page.getByRole("textbox",{name:"Bullet",exact:true}).first();
 await evidence.fill("Built TypeScript services for billing and reduced cycle time by 20%.");
 await page.locator(".resume-sheet").first().getByText("Built TypeScript services for billing and reduced cycle time by 20%.",{exact:true}).waitFor();
 const button=page.getByRole("button",{name:"Review",exact:true});
 await capture(page,"desktop-before");
 await button.click();
 let inspector=page.getByRole("complementary",{name:"Resume review"});
 await inspector.waitFor();
 assert.equal(await button.getAttribute("aria-expanded"),"true");
 assert.equal(await page.getByRole("dialog",{name:"Resume review"}).count(),0);
 const assertSetup=async panel=>{
   await panel.getByRole("button",{name:"Review · free trial",exact:true}).waitFor();
   assert.equal(await panel.getByRole("button",{name:/local evidence|import local|check evidence/i}).count(),0);
   assert.equal(await panel.getByRole("checkbox",{name:/I agree|I consent/}).count(),0);
   await panel.getByText(/30-day trial cookie/).waitFor();
   assert.equal(await panel.locator(".destiny-metric-value").count(),0);
 };
 await assertSetup(inspector);
 await inspector.getByRole("textbox",{name:"Job description (optional)"}).fill("Requirements\n- Experience with TypeScript\n- Kubernetes experience");
 await inspector.getByRole("button",{name:/Job criteria · 2 selected/}).waitFor();
 assert.deepEqual(writes,[]);
 await page.getByText("Draft created",{exact:true}).waitFor({state:"hidden"});await capture(page,"desktop-after");
 await inspector.getByRole("button",{name:"Close inspector"}).click();await inspector.waitFor({state:"hidden"});
 await button.click();await assertSetup(inspector);
 await inspector.getByRole("button",{name:"Close inspector"}).click();await inspector.waitFor({state:"hidden"});
 await evidence.fill("Built TypeScript services for billing and reduced cycle time by 20%.");
 await page.getByRole("button",{name:"Save draft",exact:true}).click();
 await page.getByText("Guest draft",{exact:true}).waitFor();
 await documentAction(page,"Resume settings");
 await page.getByRole("dialog",{name:"Resume settings"}).getByRole("button",{name:"Review résumé…"}).click();
 await inspector.waitFor();await assertSetup(inspector);await inspector.getByRole("button",{name:"Close inspector"}).click();await inspector.waitFor({state:"hidden"});
 for(const width of [390,320]){
   await page.setViewportSize({width,height:900});await capture(page,`mobile-${width}-before`);await button.click();
   const sheet=page.getByRole("dialog",{name:"Resume review"});await assertSetup(sheet);
   const bounds=await sheet.boundingBox();assert(bounds.width<=width+1&&bounds.height<=721&&bounds.x>=-1,"Mobile sheet fits viewport");
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,"No page horizontal overflow");await capture(page,`mobile-${width}-after`);
   await sheet.getByRole("button",{name:"Close inspector"}).click();await sheet.waitFor({state:"hidden"});
 }
 await page.setViewportSize({width:1280,height:900});await page.emulateMedia({reducedMotion:"no-preference"});
 const dock=page.locator('.review-dock-host');
 const closedWidth=await dock.evaluate(el=>el.getBoundingClientRect().width);assert(closedWidth<=1);
 await page.waitForFunction(()=>!matchMedia("(prefers-reduced-motion: reduce)").matches);
 // Start collecting before the trusted click to avoid sampling only after the
 // short transition has completed on slower test runners.
 const sample=()=>dock.evaluate(el=>new Promise(resolve=>{const frames=[],events=[];const event=e=>{if(e.propertyName==="width")events.push(e.type)};el.addEventListener("transitionrun",event);el.addEventListener("transitionend",event);const started=performance.now();function frame(){frames.push(Math.round(el.getBoundingClientRect().width));if(performance.now()-started<900)requestAnimationFrame(frame);else{el.removeEventListener("transitionrun",event);el.removeEventListener("transitionend",event);resolve({widths:[...new Set(frames)],events,duration:getComputedStyle(el).transitionDuration})}}frame()}));
 const [animated]=await Promise.all([sample(),button.click()]);
 console.log("Review dock open animation:",JSON.stringify(animated));
 assert(animated.widths.length>2,"Desktop dock opens through intermediate widths");assert(animated.events.includes("transitionrun"));assert(!animated.duration.split(',').every(v=>v.trim()==='0s'));
 await page.getByRole("complementary",{name:"Resume review"}).getByRole("button",{name:"Close inspector"}).click();
 await page.waitForFunction(()=>document.querySelector('.review-dock-host').getBoundingClientRect().width<=1);
 assert.equal(await dock.getAttribute("inert"),"");
 await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Review');
 await page.emulateMedia({reducedMotion:"reduce"});
 assert(await dock.evaluate(el=>getComputedStyle(el).transitionDuration.split(',').every(v=>v.trim()==='0s')),"Reduced motion disables desktop fold");
 const longJD=process.env.REVIEW_LONG_JD_FILE?readFileSync(process.env.REVIEW_LONG_JD_FILE,"utf8"):`Backend engineer. Our fictional startup designs high-throughput backend services. ${"System design and development: implement scalable backend services using Java, Spring Boot, microservices, MySQL, ClickHouse, MongoDB, Redis, Docker, Kubernetes, AWS, Kafka, TypeScript, REST APIs, JWT, observability, CI/CD and comprehensive tests. ".repeat(10)}\nRequirements\n- Experience with TypeScript\n- Kafka\n- Kubernetes\n- Redis\n- Java\n- Spring Boot\n- MySQL\n- ClickHouse\n- Docker\n- AWS\n- MongoDB\n- REST API\n- CI/CD`;
 for(const width of [1440,1280,1024,390,320]){
   await page.setViewportSize({width,height:900});await button.click();
   const panel=page.getByRole(width<768?"dialog":"complementary",{name:"Resume review"});await panel.waitFor();
   const edit=panel.getByRole("button",{name:"Edit criteria",exact:true});if(await edit.isVisible())await edit.click();
   const jd=panel.getByRole("textbox",{name:"Job description"});await jd.fill(longJD+"\nFixture viewport "+width);
   const body=panel.locator('[data-slot="inspector-body"]');const footer=panel.locator('[data-slot="inspector-footer"]');
   assert(await footer.isVisible());assert(await body.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   const bounds=await panel.boundingBox();assert(bounds&&bounds.x>=-1&&bounds.x+bounds.width<=width+1);
   if(width<768)assert(bounds.height<=900*.8+2);
   if(width>=768){await page.waitForFunction(()=>document.querySelector('.editor > .inspector')?.getBoundingClientRect().width<=1);assert.equal(await page.locator('.editor > .inspector').getAttribute('inert'),'');assert.equal(await page.locator('.editor > .canvas').isVisible(),true);}
   await panel.getByRole("button",{name:"Find criteria"}).click();await panel.getByText("Confirm the criteria to check",{exact:true}).waitFor();
   const search=panel.getByRole("searchbox",{name:"Find a criterion"});await search.fill("Redis");await panel.getByRole("checkbox",{name:"Redis",exact:true}).check();await search.fill("TypeScript");await panel.getByRole("checkbox",{name:"TypeScript",exact:true}).check();await search.fill("Redis");assert.equal(await panel.getByRole("checkbox",{name:"Redis",exact:true}).isChecked(),true);await search.fill("");
   assert(await body.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   if(width===1440||width===390)await capture(page,`long-jd-${width}`);
   await panel.getByRole("button",{name:"Close inspector"}).click();await panel.waitFor({state:"hidden"});
 }
 await page.setViewportSize({width:390,height:900});
 await page.goto(new URL("/review-example.html",origin).href);
 await page.getByText("Synthetic fixture · not an actual review",{exact:true}).waitFor();
 await page.getByRole("group",{name:"Resume quality"}).getByRole("button",{name:"Resume quality Breakdown"}).click();
 if(output)await page.screenshot({path:join(output,"fictional-scores-breakdown.png"),animations:"disabled",fullPage:true});
 await page.getByRole("button",{name:/Impact & evidence/}).click();
 await page.getByText(/35% rubric weight/).waitFor();
 await capture(page,"fictional-score-badge-explanation");
 await page.getByRole("button",{name:"pending",exact:true}).click();
 assert.equal(await page.getByRole("group",{name:"Resume quality"}).getAttribute("aria-busy"),"true");
 await capture(page,"fictional-pending-scores");
 await page.getByRole("button",{name:"unavailable",exact:true}).click();
 await page.getByRole("group",{name:"Resume quality"}).getByText("Review unavailable",{exact:true}).waitFor();
 await page.getByRole("button",{name:"complete",exact:true}).click();
 await page.getByRole("button",{name:"Toggle stale"}).click();
 await page.getByText("Stale · previous revision",{exact:true}).waitFor();
 await page.getByRole("button",{name:/Verified evidence/}).click();
 assert.equal(await page.getByRole("button",{name:"Go to block"}).count(),0);
 assert.equal(await page.getByRole("button",{name:"Ignore evidence"}).count(),0);
 await page.getByRole("button",{name:"Toggle stale"}).click();
 await page.getByRole("button",{name:"Ignore evidence"}).click();
 await page.getByRole("button",{name:"Restore evidence"}).waitFor();
 await page.getByText("0/5 credits left",{exact:true}).waitFor();
 if(output)await page.screenshot({path:join(output,"fictional-account-credits.png"),animations:"disabled",fullPage:true});
 await page.getByRole("button",{name:"Toggle guest"}).click();
 await page.getByText("0/1 trial reviews left",{exact:true}).waitFor();
 await page.getByText("Different context · no delta",{exact:true}).waitFor();
 if(output)await page.screenshot({path:join(output,"fictional-hosted-states-not-live.png"),animations:"disabled",fullPage:true});
 assert.deepEqual(writes,[],"Opening and editing guest review must never send API writes");
 const wsResponse=await fetch(new URL("/api/workspace",origin),{method:"POST",headers:{Authorization:"Bearer dev","Content-Type":"application/json",Origin:origin.origin},body:"{}"});assert(wsResponse.ok);const accountDraft=(await wsResponse.json()).drafts[0];assert(accountDraft);
 const privateContext=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:"reduce"});const privatePage=await privateContext.newPage();privatePage.setDefaultTimeout(90000);const historyCalls=[];const historyItem={jobId:"rj_00000000-0000-4000-8000-000000000001",createdAt:Date.now(),revisionId:`${accountDraft.id}:${accountDraft.revision}`,revisionHash:"a".repeat(64),lensHash:null,rubric:"2.0.0-draft",parser:"editor-tree/1",prompt:"synthetic-browser-fixture",model:"jev-1.16.0",qualityScore:72,matchScore:null};
 await privatePage.route("**/api/reviews/**",async route=>{const request=route.request(),action=new URL(request.url()).pathname.split("/").at(-1),body=request.postDataJSON();historyCalls.push({action,body,headers:request.headers()});assert.equal(request.method(),"POST");assert.equal(request.headers().authorization,"Bearer dev");if(action==="history"){assert.deepEqual(body,{target:{id:accountDraft.id},limit:20});return route.fulfill({json:{items:historyCalls.some(c=>c.action==="delete")?[]:[historyItem]}})}if(action==="delete"){assert.deepEqual(body,{jobId:historyItem.jobId,confirm:true});return route.fulfill({json:{deleted:true,jobId:historyItem.jobId}})}throw Error("Unexpected private review endpoint: "+action)});
 await privatePage.goto(new URL("/resumes/"+accountDraft.id,origin).href,{waitUntil:"domcontentloaded",timeout:90000});await privatePage.getByRole("button",{name:"Review",exact:true}).click();const review=privatePage.getByRole("complementary",{name:"Resume review"});await review.getByRole("button",{name:"History",exact:true}).click();const history=review.getByRole("region",{name:"Review history"});await history.getByText("Private hosted reviews for this resume.",{exact:false}).waitFor();await history.getByText("Quality 72",{exact:false}).waitFor();assert.deepEqual(historyCalls.map(c=>c.action),["history"]);await captureFixture(privatePage,"private-review-history-synthetic");await history.getByRole("button",{name:"Delete",exact:true}).click();await history.getByRole("group",{name:"Confirm review deletion"}).getByRole("button",{name:"Delete result"}).click();await history.getByText("No hosted reviews for this resume yet.",{exact:true}).waitFor();assert.deepEqual(historyCalls.map(c=>c.action),["history","delete"]);assert.equal(historyCalls[0].headers.authorization,"Bearer dev");await captureFixture(privatePage,"private-review-history-deleted");await privateContext.close();
 console.log("Guest Review inspector: desktop, mobile 390/320, close/reopen, Settings fallback and no pre-action API writes passed. Private ReviewHistory browser: authenticated exact-draft list and confirmed delete passed.");
}finally{await browser.close();}
