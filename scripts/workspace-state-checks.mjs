// Run against a fresh, loopback-only Vite demo using a synthetic database.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5173");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname), "Use an isolated loopback demo");
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(10000);
  page.on("dialog", (dialog) => dialog.accept());
  let workspaceRequests = 0;
  let rejectRefresh = false;
  await page.route("**/api/workspace", (route) => {
    workspaceRequests++;
    return rejectRefresh
      ? route.fulfill({ status: 503, json: { error: "Synthetic refresh interruption" } })
      : route.continue();
  });
  // Never write to the demo; deliberately leave the changed draft unsaved.
  await page.route("**/api/draft_save", (route) =>
    route.fulfill({ status: 503, json: { error: "Synthetic save interruption" } }),
  );

  await page.goto(base.href);
  await page.locator(".shell .editor .pane .block").first().waitFor();
  await page.getByRole("button", { name: "Design", exact: true }).click();
  await page.reload();
  await page.locator(".tabs [aria-pressed=true]:text('Design')").waitFor();
  await page.getByRole("button", { name: "Content", exact: true }).click();
  const field = page.locator(".edit-field textarea:visible, .edit-field input[type=text]:visible").first();
  const marker = "Synthetic unsaved workspace recovery 731905";
  await field.fill(marker);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Your edits are still here.", { exact: false }).waitFor();
  const before = workspaceRequests;
  rejectRefresh = true;
  await page.waitForTimeout(1600); // Exercise the refresh after its intentional focus debounce.
  const refresh = page.waitForResponse((r) => r.url().endsWith("/api/workspace") && r.status() === 503);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await refresh;
  await page.locator(".shell .editor").waitFor();
  assert.equal(workspaceRequests, before + 1, "Refresh events must coalesce");
  assert.equal(await field.inputValue(), marker, "Failed refresh must not reset dirty text");

  rejectRefresh = false;
  await page.reload();
  await field.waitFor();
  assert.equal(await field.inputValue(), marker, "Reload must restore pending content");
  assert.equal(await page.getByText("Unable to open", { exact: true }).count(), 0);

  const unavailable = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await unavailable.addInitScript(() => {
    for (const key of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, key, {
        get() { throw new DOMException("Blocked", "SecurityError"); },
      });
    }
  });
  await unavailable.goto(base.href);
  await unavailable.locator(".shell .editor").waitFor();
  await unavailable.getByRole("button",{name:"Settings",exact:true}).click();
  await unavailable.getByRole("button",{name:"Dark",exact:true}).click();
  await unavailable.getByRole("button",{name:"Close settings",exact:true}).click();
  assert(await unavailable.locator(".shell.dark").count());
  await unavailable.locator(".shell .editor").waitFor();
  console.log("Workspace state checks passed");
} finally {
  await browser.close();
}
