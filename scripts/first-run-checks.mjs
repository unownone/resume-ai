// Synthetic inputs only. This exercises the real Worker via Vite's local DB.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";
const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const dir = process.env.FIRST_RUN_SHOTS;
if (dir) await mkdir(dir, { recursive: true });
try {
  for (const width of [1440, 768, 390, 320]) {
    const page = await browser.newPage({
      viewport: {
        width,
        height:
          width === 1440
            ? 940
            : width === 768
              ? 1024
              : width === 390
                ? 844
                : 740,
      },
      reducedMotion:
        width === 768 || width === 320 ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(20000);
    // No external calls or live account required. The SDK test double restores
    // the guest session in Vite, as in guest-signin-checks.
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === base.origin
        ? route.continue()
        : route.abort(),
    );
    await page.route(/\/firebase_app\.js(?:\?|$)/, (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: "export const initializeApp = () => ({});",
      }),
    );
    await page.route(/\/firebase_auth\.js(?:\?|$)/, (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `
      export const getAuth=()=>({});
      export class GoogleAuthProvider {}
      export const onAuthStateChanged=(_,notify)=>{queueMicrotask(()=>notify(null));return ()=>{}};
      export const getRedirectResult=async()=>null;
    `,
      }),
    );
    const writes = [];
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (req) => {
      if (
        req.method() === "POST" &&
        new URL(req.url()).pathname.startsWith("/api/")
      )
        writes.push(req);
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const snap = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(350);
      if (dir)
        await page.screenshot({
          path: dir + "/" + name + "-" + width + ".png",
        });
      assert(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll(".manage,.feedback-panel")].every(
              (el) => el.scrollWidth <= el.clientWidth + 1,
            ),
        ),
        "Horizontal overflow " + width,
      );
    };
    await page.goto(new URL("/?guest-test", base).href, { timeout: 60000 });
    await button("Try the demo").waitFor({ timeout: 45000 });
    await snap("workspace");
    const help = button("Help & feedback");
    const hit = await help.boundingBox();
    assert(hit && hit.width >= 44 && hit.height >= 44, JSON.stringify(hit));
    await help.hover();
    assert.equal(await page.locator(".feedback-panel").count(), 0);
    await help.focus();
    await page.keyboard.press("Enter");
    const message = page.getByRole("textbox", { name: "Message", exact: true });
    await message.waitFor();
    await snap("help");
    const panel = await page.locator(".feedback-panel").boundingBox();
    const viewport = page.viewportSize();
    assert(panel && viewport);
    if (width >= 768) {
      assert.equal(panel.width, 416);
      assert(Math.abs(panel.x * 2 + panel.width - width) <= 1);
      assert(Math.abs(panel.y * 2 + panel.height - viewport.height) <= 1);
      assert(panel.height < 380);
      assert(await message.evaluate((el) => el === document.activeElement));
    } else {
      assert.equal(panel.y + panel.height, viewport.height);
      assert.equal(panel.width, width);
      assert(panel.height < viewport.height / 2);
    }
    for (const control of [
      button("Close feedback"),
      button("Send"),
      button("Options"),
    ]) {
      const box = await control.boundingBox();
      assert(box && box.width >= 44 && box.height >= 44, JSON.stringify(box));
    }
    assert(await button("Send").isDisabled());
    await page.keyboard.press("Escape");
    await message.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute("aria-label") ===
        "Help & feedback",
    );
    await help.click();
    await message.fill("Synthetic test " + width);
    {
      await button("Options").click();
      const check = page.getByRole("checkbox", { name: "Include diagnostics" });
      assert(!(await check.isChecked()));
      await snap("options");
      const expanded = await page.locator(".feedback-panel").boundingBox();
      assert(
        expanded &&
          expanded.y >= 0 &&
          expanded.y + expanded.height <= viewport.height,
      );
      if (width === 390) await check.click();
    }
    {
      await page.route(
        "**/api/feedback",
        (route) => route.fulfill({ status: 503, body: "{}" }),
        { times: 1 },
      );
      await button("Send").click();
      await button("Retry").waitFor();
      assert.equal(await message.inputValue(), "Synthetic test " + width);
    }
    const result = page.waitForResponse(
      (res) => new URL(res.url()).pathname === "/api/feedback",
    );
    await button("Retry").click();
    const response = await result;
    assert.equal(response.status(), 201, await response.text());
    assert.deepEqual(response.request().postDataJSON(), {
      kind: "feedback",
      message: "Synthetic test " + width,
      ...(width === 390
        ? { diagnostics: { screen: "resumes", build: "workspace-v1" } }
        : {}),
    });
    for (const key of ["cookie", "authorization"])
      assert.equal(await response.request().headerValue(key), null);
    await page.getByText("Message received. Thank you!").waitFor();
    await button("Close feedback").click();
    await button("Skip").click();
    await button("Show guide").click();
    await button("Try the demo").click();
    await button("Try a stronger bullet").waitFor();
    await snap("demo");
    await button("Try a stronger bullet").click();
    await button("Choose a design").click();
    await button("Compact").click();
    await button("Preview export").click();
    await button("Simulate PDF export").click();
    await button("Back to resumes").click();
    await button("Try the demo").click();
    assert.match(
      await page.locator("#first-run-bullet").inputValue(),
      /^Simplified/,
    );
    await page.keyboard.press("Escape");
    await button("Try the demo").waitFor();
    await page.waitForFunction(() =>
      document.activeElement?.textContent.includes("Try the demo"),
    );
    assert.deepEqual(
      writes
        .filter((req) => !req.url().endsWith("/api/feedback"))
        .map((req) => req.url()),
      [],
    );
    assert.deepEqual(errors, []);
    console.log(width, "passed");
    await page.close();
  }
} finally {
  await browser.close();
}
