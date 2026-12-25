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
      export function onAuthStateChanged(auth, fn) { queueMicrotask(() => fn(null)); return () => {}; }
      export function getRedirectResult() { return Promise.resolve(null); }
      export function signOut() { return Promise.resolve(); }
      export function signInWithRedirect() { throw Error("Unexpected redirect in desktop test"); }
      export function signInWithPopup() {
        window.testGooglePopupCalls = (window.testGooglePopupCalls || 0) + 1;
        return Promise.reject(Object.assign(Error("Test user closed the popup"), { code: "auth/popup-closed-by-user" }));
      }
    `,
  }));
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
  console.log("One-click guest sign-in, popup cancellation, and distinct account-save gate passed.");
} finally { await browser.close(); }
