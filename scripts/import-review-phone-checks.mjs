import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin=new URL(process.env.BASE_URL||"http://127.0.0.1:5271");
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const row=(sourceId,kind,text,extra={})=>({sourceId,kind,page:1,runs:[{text}],...extra});
const evidence={format:"pdf",rows:[
 row("name","header","Avery Synthetic"),
 row("work","experience-heading","Work Experience",{observedFont:"Unverified Source Font"}),
 row("employer","employer","Fictional Studio",{runs:[{text:"Fictional Studio",link:{href:"https://example.test/ambiguous",evidence:"ambiguous"}}]}),
 row("role","role","Engineer",{date:{text:"2021–2024",basis:"ambiguous"}}),
 row("bullet","bullet","Evidence line"),
 row("omit","bullet","Do not include this fictional line"),
 row("education","heading","Education"),
]};
const upload=(name,data=evidence)=>({name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
async function api(key,body){
 const res=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev",Origin:origin.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const data=await res.json();assert(res.ok,JSON.stringify(data));return data;
}
try{
 const mobile=await browser.newPage({viewport:{width:320,height:850}});
 const guestRequests=[];
 mobile.on("request",req=>{if(req.method()==="POST"&&new URL(req.url()).pathname.startsWith("/api/"))guestRequests.push(req.url())});
 await mobile.goto(new URL("/?guest-test",origin).href);
 await mobile.getByRole("button",{name:"Import resume",exact:true}).click();
 const phone=mobile.getByRole("dialog",{name:"Import resume"});
 await phone.getByLabel("Resume file").setInputFiles(upload("mobile-guest.json"));
 await phone.getByRole("button",{name:"Read and review"}).click();
 await phone.getByRole("button",{name:"Show candidate preview",exact:true}).click();
 await phone.locator(".resume-sheet").getByText("Avery Synthetic",{exact:true}).waitFor();
 if(process.env.ISSUE21_SCREENSHOT_DIR)await mobile.screenshot({path:process.env.ISSUE21_SCREENSHOT_DIR+"/review-phone.png"});
 await phone.getByRole("button",{name:"Hide candidate preview",exact:true}).click();
 await phone.getByText("Unverified Source Font",{exact:true}).waitFor();
 if(process.env.ISSUE21_SCREENSHOT_DIR)await mobile.screenshot({path:process.env.ISSUE21_SCREENSHOT_DIR+"/review-phone-controls.png"});
 const modal=await phone.boundingBox();assert(modal&&modal.width>=300&&modal.width<=320.5&&modal.height>=770&&modal.height<=850.5,"320px review dialog must remain in viewport");
 const geom=await phone.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth}));
 assert(geom.scrollWidth<=geom.width+1,"320px import dialog overflow");
 const accept=phone.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
 if(await accept.count())await accept.check();
 await phone.getByRole("button",{name:"Create imported resume"}).click();
 await phone.waitFor({state:"hidden"});
 await mobile.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
 await mobile.getByText("Guest draft",{exact:true}).waitFor({state:"attached"});
 await mobile.getByText("Imported revision 1 · content and preview verified.",{exact:true}).waitFor({state:"attached"});
 assert.deepEqual(await mobile.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("resume-"))),[],"guest import must not persist private evidence");
 assert.deepEqual(guestRequests,[],"guest import must be local");
 assert.equal((await api("workspace",{})).drafts.filter(d=>d.name==="mobile-guest").length,0);
 console.log("320px guest review: no horizontal overflow, candidate preview and no remote writes.");
 await mobile.close();
}finally{await browser.close();}
