import assert from "node:assert/strict";
import {chromium} from "playwright-core";
const origin=new URL(process.env.BASE_URL);
assert.equal(origin.hostname,"127.0.0.1");
const browser=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]});
const evidence={format:"other",rows:[
 {sourceId:"one",kind:"header",runs:[{text:"Avery Example"}]},
 {sourceId:"two",kind:"heading",runs:[{text:"Experience"}]},
 {sourceId:"three",kind:"paragraph",runs:[{text:"Keep this fictional evidence"}]},
 {sourceId:"four",kind:"paragraph",runs:[{text:"Omit this fictional evidence"}]},
]};
const upload={name:"synthetic-reviewed.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(evidence))};
async function api(key,body){
 const r=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
 assert(r.ok,await r.clone().text());return r.json();
}
async function dialog(page){
 await page.getByRole("button",{name:"Import resume",exact:true}).first().click();
 const d=page.getByRole("dialog",{name:"Import resume"});await d.waitFor();
 await d.getByLabel("Resume file").setInputFiles(upload);await d.getByRole("button",{name:"Read and review"}).click();
 await d.getByText("Editable candidate preview",{exact:false}).waitFor();
 return d;
}
async function omit(d){
 await d.getByRole("button",{name:"Review source grouping (4 rows)"}).click();
 await d.getByRole("button",{name:"Omit this source row",exact:true}).last().click();
 assert(await d.getByRole("button",{name:"Create imported resume"}).isDisabled());
 const consent=d.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
 await consent.check();
 return consent;
}
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const writes=[];
 page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.startsWith("/api/"))writes.push(new URL(r.url()).pathname)});
 await page.goto(origin.href);
 let d=await dialog(page);
 await d.getByLabel("Resume name").fill("verification-failure");
 await d.getByLabel("I reviewed the original values, proposed changes and remaining limitations").check();
 await page.route("**/api/draft_verify",route=>route.fulfill({status:500,contentType:"application/json",body:JSON.stringify({error:"synthetic verification unavailable"})}));
 await d.getByRole("button",{name:"Create imported resume"}).click();
 await d.waitFor({state:"hidden",timeout:60000});
 await page.getByText(/Import saved, but this revision could not be verified/).waitFor();
 assert.equal((await api("workspace",{})).drafts.filter(r=>r.name==="verification-failure").length,1);
 await page.unroute("**/api/draft_verify");
 await page.close();
 console.log("Failed verification non-retry verified.");
 // Guest route: import, explicit omit and exact revision verification stay local.
 const guest=await browser.newPage({viewport:{width:1440,height:1000}});
 const requests=[];
 guest.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.startsWith("/api/"))requests.push(new URL(r.url()).pathname)});
 await guest.goto(new URL("/?guest-test",origin).href);
 d=await dialog(guest);await omit(d);await d.getByRole("button",{name:"Create imported resume"}).click();
 await d.waitFor({state:"hidden",timeout:60000});
 await guest.getByText("Imported revision 1 · content and preview verified.",{exact:true}).waitFor();
 await guest.locator(".resume-sheet").first().getByText("Avery Example",{exact:true}).waitFor();
 assert.equal(await guest.locator(".resume-sheet").first().getByText("Omit this fictional evidence",{exact:true}).count(),0);
 assert.deepEqual(requests,[]);
 const storage=await guest.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("resume-")));
 assert.deepEqual(storage,[]);
 assert.equal((await api("workspace",{})).drafts.filter(r=>r.name==="synthetic-reviewed").length,0);
 console.log("Import review: non-retried failed verification, guest zero remote writes/storage.");
}finally{await browser.close();}
