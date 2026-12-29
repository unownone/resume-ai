import { shareAction } from "./workspace-menu-helpers.mjs";
// Test the real guest click target without visiting Google or a live account.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  const routeSdk = (path) => new RegExp("/firebase_" + path + "\\.js(?:\\?|$)");
  const popupCalls = () => page.evaluate(() => window.testGooglePopupCalls || 0);
  await page.route("**/*", (route) => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  await page.route(routeSdk("app"), (route) => route.fulfill({
    contentType: "application/javascript", body: "export const initializeApp = () => ({});",
  }));
  await page.route(routeSdk("auth"), (route) => route.fulfill({
    contentType: "application/javascript",
    body: `
      export const getAuth = () => ({});
      export class GoogleAuthProvider {}
      export function onAuthStateChanged(auth, fn) { window.testAuthObserver=fn;queueMicrotask(() => fn(null)); return () => {}; }
      export function getRedirectResult() { return Promise.resolve(null); }
      export function signOut() { return Promise.resolve(); }
      export function signInWithRedirect() { throw Error("Unexpected redirect in desktop test"); }
      export function signInWithPopup() {
        window.testGooglePopupCalls = (window.testGooglePopupCalls || 0) + 1;
        if(window.testReviewAuthSuccess){const user={uid:"fictional-review-owner",displayName:"Fixture",email:"fixture@example.invalid",getIdToken:async()=>"synthetic-auth"};queueMicrotask(()=>window.testAuthObserver(user));return Promise.resolve({user});}
        return Promise.reject(Object.assign(Error("Test user closed the popup"), { code: "auth/popup-closed-by-user" }));
      }
    `,
  }));
  const wsResponse=await fetch(new URL("/api/workspace",base),{method:"POST",headers:{Authorization:"Bearer dev","Content-Type":"application/json",Origin:base.origin},body:"{}"});assert(wsResponse.ok);
  const ws=await wsResponse.json(),fixture=ws.drafts[0];assert(fixture);
  const reviewRequests=[],saveRequests=[];
  const savedId="00000000-0000-4000-8000-000000000991";
  await page.route("**/api/workspace",r=>r.fulfill({json:ws}));
  await page.route("**/api/draft_save",r=>{const body=r.request().postDataJSON();saveRequests.push(body);assert.equal(body.name,"Guest stays in this tab");assert(JSON.stringify(body.children).includes("Unsaved exact review evidence"));assert.equal(body.id,undefined);assert.equal(body.slug,undefined);return r.fulfill({json:{...ws,version:ws.version+1,drafts:[...ws.drafts,{...fixture,...body,id:savedId,revision:1,slug:null}]}})});
  await page.route("**/api/reviews/**",r=>{reviewRequests.push({path:new URL(r.request().url()).pathname,method:r.request().method()});return r.fulfill({json:{account:false}})});
  await page.goto(new URL("/?guest-test", base).href);
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  await signIn.click();
  await page.waitForFunction(() => window.testGooglePopupCalls === 1);
  assert.equal(await page.getByRole("dialog").count(), 0, "Dashboard sign-in must not open an app confirmation");
  assert.equal(await popupCalls(), 1, "One click starts Google exactly once");
  await page.getByRole("button", { name: "Start with a blank resume", exact: true }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("textbox", { name: "Name" }).fill("Guest stays in this tab");
  await form.getByRole("button", { name: "Create draft" }).click();
  await page.getByText("Guest draft", { exact: true }).waitFor();
  const samePath = page.url();
  await signIn.click();
  await page.waitForFunction(() => window.testGooglePopupCalls === 2);
  assert.equal(page.url(), samePath);
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.getByRole("button", { name: "Resume actions for Guest stays in this tab", exact: true }).waitFor();
  await shareAction(page, "Save to account");
  await page.getByRole("dialog", { name: "Save to account" }).waitFor();
  assert.equal(await popupCalls(), 2, "Explicit Save to account still retains its private-save explanation");
  await page.getByRole("button",{name:"Keep editing as guest",exact:true}).click();
  const bullet=page.getByRole("textbox",{name:"Bullet",exact:true}).first();
  await bullet.fill("Unsaved exact review evidence");
  await page.getByRole("button",{name:"Sign in to review",exact:true}).click();
  await page.waitForFunction(()=>window.testGooglePopupCalls===3);
  assert.equal(await bullet.inputValue(),"Unsaved exact review evidence");
  assert.equal(await page.getByRole("dialog",{name:"Resume review"}).count(),0);assert.deepEqual(reviewRequests,[]);assert.deepEqual(saveRequests,[]);
  await page.evaluate(()=>window.testReviewAuthSuccess=true);
  await page.getByRole("button",{name:"Sign in to review",exact:true}).click();
  await page.getByRole("button",{name:"Save draft to review",exact:true}).waitFor();
  assert.equal(await bullet.inputValue(),"Unsaved exact review evidence");
  assert.equal(page.url(),samePath);assert.deepEqual(reviewRequests,[]);assert.deepEqual(saveRequests,[]);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem("resume-guest-account-handoff:v1")),null);
  await page.getByRole("button",{name:"Save draft to review",exact:true}).click();
  await page.waitForURL(new RegExp("/resumes/"+savedId+"$"));
  assert.equal(saveRequests.length,1);assert.deepEqual(reviewRequests,[]);
  console.log("Direct guest review login cancellation/success preserves exact unsaved draft, no review/cookie/save until explicit private save.");
} finally { await browser.close(); }
