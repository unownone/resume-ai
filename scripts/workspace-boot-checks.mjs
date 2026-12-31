import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base = new URL(process.env.BASE_URL);
assert(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  const response = await fetch(new URL("/api/workspace",base), {method:"POST",headers:{Authorization:"Bearer dev","Content-Type":"application/json"},body:"{}"});
  assert(response.ok); const ownerWorkspace = await response.json();
  for (const sample of [
    { width:1440,height:900,theme:"dark",rail:"expanded",owner:false },
    { width:1280,height:800,theme:"light",rail:"collapsed",owner:false },
    { width:390,height:844,theme:"dark",rail:"expanded",owner:false },
    { width:1440,height:900,theme:"light",rail:"expanded",owner:true },
  ]) {
    const context = await browser.newContext({viewport:{width:sample.width,height:sample.height},colorScheme:sample.theme==="dark"?"light":"dark"});
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    await page.addInitScript(({theme,rail})=>{
      localStorage.setItem("resume-theme",theme); localStorage.setItem("resume-sidebar",rail);
      window.bootEvidence={frames:[],violations:[]}; let started=false, finished=false;
      const tick=()=>{
        const boot=document.querySelector("[data-workspace-boot]");
        const shell=document.querySelector(".destiny.shell");
        const visible=el=>el&&getComputedStyle(el).display!=="none"&&el.getBoundingClientRect().height>0;
        if(visible(boot)||visible(shell))started=true;
        if(started&&!finished){
          if(!visible(boot)&&!visible(shell))window.bootEvidence.violations.push("blank frame");
          if(visible(document.querySelector(".route-shell")))window.bootEvidence.violations.push("plain route flash");
          if(visible(document.querySelector(".initial-loading")))window.bootEvidence.violations.push("spinner flash");
          if(visible(boot))window.bootEvidence.frames.push(boot.hasAttribute("data-client")?"react":"ssr");
          if(visible(shell)){window.bootEvidence.frames.push("workspace");finished=true;}
        }
        requestAnimationFrame(tick);
      };requestAnimationFrame(tick);
    },sample);
    await page.route("**/*", r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
    await page.route(/\/web\/main\.tsx(?:\?|$)/,async r=>{await pause(650); await r.continue();});
    await page.route(/\/firebase_app\.js(?:\?|$)/,r=>r.fulfill({contentType:"application/javascript",body:"export const initializeApp=()=>({});"}));
    await page.route(/\/firebase_auth\.js(?:\?|$)/,r=>r.fulfill({contentType:"application/javascript",body:`
      export const getAuth=()=>({}); export class GoogleAuthProvider {}
      export function onAuthStateChanged(auth,fn){const timer=setTimeout(()=>fn(${sample.owner?'{uid:"boot-test-owner",displayName:"Fixture",email:"fixture@example.invalid",getIdToken:async()=>"dev"}':'null'}),1200);return()=>clearTimeout(timer);}
      export const getRedirectResult=async()=>null; export const signOut=async()=>{};`}));
    let workspaceDelay = 650;
    await page.route("**/api/workspace",async r=>{await pause(workspaceDelay);await r.fulfill({json:ownerWorkspace});});
    async function verify(reload){
      if(reload)await page.reload({waitUntil:"commit"});else await page.goto(new URL("/?guest-test",base).href,{waitUntil:"commit"});
      await page.locator("[data-workspace-boot]:visible").waitFor();
      const boot=await page.evaluate(()=>{
        const s=document.querySelector("[data-workspace-boot]");const h=s.querySelector(".boot-header");const n=s.querySelector(".boot-rail");
        return {background:getComputedStyle(s).backgroundColor,header:h.getBoundingClientRect().height,rail:n.getBoundingClientRect().width,privateText:s.textContent.includes("fixture@example.invalid"),actions:s.querySelectorAll("button,a,input").length};
      });
      assert.equal(boot.privateText,false);assert.equal(boot.actions,0);
      await page.locator(".destiny.shell .workspace-header").waitFor();
      const actual=await page.evaluate(()=>{
        const s=document.querySelector(".destiny.shell");
        return { background:getComputedStyle(s).backgroundColor,header:s.querySelector(".workspace-header").getBoundingClientRect().height,rail:s.querySelector(".workspace-nav-rail").getBoundingClientRect().width };
      });
      assert.equal(boot.background,actual.background,"Paper theme flash");
      assert(Math.abs(boot.header-actual.header)<=1,`Header shift: ${JSON.stringify({boot,actual})}`);
      assert(Math.abs(boot.rail-actual.rail)<=1,`Sidebar shift: ${JSON.stringify({boot,actual})}`);
      await page.waitForFunction(()=>window.bootEvidence.frames.includes("workspace"));
      const evidence=await page.evaluate(()=>window.bootEvidence);
      assert(evidence.frames.includes("ssr"),"server boot not visible before JS");
      assert(evidence.frames.includes("react"),"React boot not visible while auth pending");
      assert(evidence.frames.includes("workspace"));
      assert.deepEqual(evidence.violations,[]);
      assert.equal(await page.locator("[data-workspace-boot]").count(),0);
      assert.equal(await page.locator(".shell").getByText("Edit and export for free. Sign in to save.",{exact:true}).count(),sample.owner?0:1);
      console.log(`${sample.width}px ${sample.theme} ${sample.rail} ${sample.owner?"owner":"guest"} ${reload?"reload":"cold"}: ${JSON.stringify({boot,actual,frames:evidence.frames.length})}`);
    }
    await verify(false);await verify(true);
    if (sample.owner && ownerWorkspace.drafts[0]?.id) {
      const draftId = ownerWorkspace.drafts[0].id;
      await page.goto(new URL(`/resumes/${draftId}?guest-test`, base).href, { waitUntil: "commit" });
      await page.locator("[data-workspace-boot]:visible").waitFor();
      const bootEditor = await page.evaluate(() => {
        const s = document.querySelector("[data-workspace-boot]");
        const paper = s.querySelector(".boot-paper");
        return {
          background: getComputedStyle(s).backgroundColor,
          header: s.querySelector(".boot-header").getBoundingClientRect().height,
          rail: s.querySelector(".boot-rail").getBoundingClientRect().width,
          inspector: s.querySelector(".boot-inspector").getBoundingClientRect().width,
          tabs: s.querySelector(".boot-tabs").getBoundingClientRect().height,
          paperTop: paper ? paper.getBoundingClientRect().top : null,
          privateText: s.textContent.includes("fixture@example.invalid"),
          actions: s.querySelectorAll("button,a,input").length,
        };
      });
      assert.equal(bootEditor.privateText, false);
      assert.equal(bootEditor.actions, 0);
      // Warm reload: SWR cache should paint editor before delayed /api/workspace finishes.
      workspaceDelay = 1800;
      const tStart = Date.now();
      await page.reload({ waitUntil: "commit" });
      await page.locator(".destiny.shell .editor").waitFor();
      const warmMs = Date.now() - tStart;
      await page.waitForSelector(".preview-frame");
      const actualEditor = await page.evaluate(() => {
        const s = document.querySelector(".destiny.shell");
        const frame = s.querySelector(".preview-frame");
        return {
          background: getComputedStyle(s).backgroundColor,
          header: s.querySelector(".workspace-header").getBoundingClientRect().height,
          rail: s.querySelector(".workspace-nav-rail").getBoundingClientRect().width,
          inspector: s.querySelector(".inspector").getBoundingClientRect().width,
          tabs: s.querySelector(".inspector .tabs").getBoundingClientRect().height,
          paperTop: frame ? frame.getBoundingClientRect().top : null,
        };
      });
      assert.equal(bootEditor.background, actualEditor.background, "Editor Paper theme flash");
      assert(Math.abs(bootEditor.header - actualEditor.header) <= 1, `Editor header shift: ${JSON.stringify({ bootEditor, actualEditor })}`);
      assert(Math.abs(bootEditor.rail - actualEditor.rail) <= 1, `Editor rail shift: ${JSON.stringify({ bootEditor, actualEditor })}`);
      assert(Math.abs(bootEditor.inspector - actualEditor.inspector) <= 1, `Editor inspector shift: ${JSON.stringify({ bootEditor, actualEditor })}`);
      assert(Math.abs(bootEditor.tabs - actualEditor.tabs) <= 1, `Editor tabs shift: ${JSON.stringify({ bootEditor, actualEditor })}`);
      if (bootEditor.paperTop !== null && actualEditor.paperTop !== null) {
        assert(Math.abs(bootEditor.paperTop - actualEditor.paperTop) <= 4, `Editor paper top shift: ${JSON.stringify({ bootEditor, actualEditor })}`);
      }
      assert(warmMs < 3500, `Expected warm SWR reload before slow API completed, took ${warmMs}ms`);
      console.log(`editor warm reload (${sample.width}px ${sample.theme}): ${JSON.stringify({ bootEditor, actualEditor, warmMs })}`);
    }
    await context.close();
  }
} finally { await browser.close(); }
