import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.BASE_URL);
assert(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({ executablePath:process.env.CHROME,args:["--no-sandbox"] });
try {
  const page = await browser.newPage({viewport:{width:1440,height:900},reducedMotion:"reduce"});
  page.setDefaultTimeout(25_000);
  const api = await fetch(new URL("/api/workspace",base), {method:"POST",
    headers:{Authorization:"Bearer dev","Content-Type":"application/json"},body:"{}"});
  const workspace = await api.json();
  assert(api.ok,JSON.stringify(workspace));
  const draft = workspace.drafts[0];
  let guestFlash = false;
  let refreshed = false;
  await page.exposeFunction("sawGuestUi", () => { guestFlash = true; });
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector(".shell") && document.body?.textContent?.includes("No account needed")) window.sawGuestUi();
    }).observe(document,{subtree:true,childList:true});
  });
  await page.route(/\/firebase_app\.js(?:\?|$)/, r => r.fulfill({contentType:"application/javascript",body:"export const initializeApp = () => ({});"}));
  await page.route(/\/firebase_auth\.js(?:\?|$)/, r => r.fulfill({contentType:"application/javascript",body:`
    export const getAuth=()=>({});
    export class GoogleAuthProvider {}
    export function onAuthStateChanged(auth, fn) {
      const timer=setTimeout(()=>fn({uid:"redux-account",displayName:"Fixture",email:"fixture@example.invalid",getIdToken:async()=>"dev"}),700);
      return ()=>clearTimeout(timer);
    }
    export const getRedirectResult=async()=>null;
    export const signOut=async()=>{};
  `}));
  await page.route("**/api/workspace", (route) => route.fulfill({json:refreshed ? {...workspace,version:workspace.version+1} : workspace}));
  await page.goto(new URL("/resumes/" + draft.id + "?guest-test", base).href);
  await page.locator(".shell .editor .pane .block").first().waitFor();
  assert.equal(guestFlash,false,"Restoring an account must not first mount the guest workspace");
  const zoomIn=page.getByRole("button",{name:"Zoom in",exact:true});
  await zoomIn.click();
  const reset=page.getByRole("button",{name:/Reset zoom/});
  const zoom=await reset.getAttribute("aria-label");
  const design=page.getByRole("button",{name:"Design",exact:true});
  await design.click();
  await page.locator(".tabs [aria-pressed=true]:text('Design')").waitFor();
  const editor=await page.locator(".editor").elementHandle();
  assert(editor);
  await page.waitForTimeout(1550); // Refresh is intentionally focus-debounced.
  refreshed=true;
  const reload=page.waitForResponse(r=>r.url().endsWith("/api/workspace")&&r.ok());
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await reload;
  assert.equal(await editor.evaluate(el=>el===document.querySelector(".editor")),true,"Refresh remounted the workspace");
  assert.equal(await design.getAttribute("aria-pressed"),"true");
  assert.equal(await reset.getAttribute("aria-label"),zoom);
  await page.reload();
  await page.locator(".tabs [aria-pressed=true]:text('Design')").waitFor();
  assert.equal(await reset.getAttribute("aria-label"),zoom,"Same-tab reload should restore explicit zoom");
  console.log("Redux account boot, stable background refresh, and same-tab editor recovery passed");
} finally { await browser.close(); }
