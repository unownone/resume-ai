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
    await snap("help");
    const panel = page.locator(".feedback-panel");
    const box = await panel.boundingBox(),
      v = page.viewportSize();
    assert(box && v && box.height < 180);
    assert.equal(
      Math.round(box.x + box.width),
      width - (width >= 768 ? 24 : 8),
    );
    assert.equal(
      Math.round(box.y + box.height),
      v.height - (width >= 768 ? 24 : 8),
    );
    assert(await help.evaluate((el) => el === document.activeElement));
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    assert(await help.evaluate((el) => el === document.activeElement));
    const requests = [];
    await page.route("**/api/feedback/rating", (route) => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({
        status: requests.length === 1 ? 502 : 201,
        body: "{}",
      });
    });
    await help.click();
    const star = page.getByRole("radio", { name: "4 stars" });
    const size = await star.boundingBox();
    assert(size.width >= 44 && size.height >= 44);
    const privacy = (flag) =>
      page.evaluate(
        (value) =>
          Object.defineProperty(navigator, "globalPrivacyControl", {
            configurable: true,
            value,
          }) && null,
        flag,
      );
    if (width === 320) await privacy(true);
    if (width === 768) {
      await page.getByRole("radio", { name: "1 star", exact: true }).focus();
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      assert.equal(requests.length, 0);
      await page.keyboard.press("Space");
    } else await star.click();
    if (width === 320) {
      await page.getByText("Analytics off · rating not sent").waitFor();
      assert.equal(requests.length, 0);
      await privacy(false);
      await button("Retry").click();
      await page.getByText("Rating not sent", { exact: true }).waitFor();
    }
    await button("Retry").click();
    await page.getByText("Thanks for rating!").waitFor();
    await star.evaluate((el) => el.click());
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0], requests[1]);
    assert.deepEqual(requests[0], {
      rating: 4,
      screen: "resumes",
      id: requests[0].id,
    });
    const message = page.getByRole("textbox", { name: "Message", exact: true });
    await snap("options");
    const notes = [];
    await page.route("**/api/feedback", (route) => {
      notes.push(route.request().postDataJSON());
      return route.fulfill({
        status: notes.length === 1 ? 502 : 201,
        body: "{}",
      });
    });
    await message.fill("fictional@example.test");
    await button("Send").click();
    await page.getByText("Remove private details or links").waitFor();
    await message.fill("Synthetic test " + width);
    await privacy(true);
    await button("Send").click();
    await page.getByText("Analytics off · note not sent").waitFor();
    assert.equal(notes.length, 0);
    await privacy(false);
    await button("Retry note").click();
    await page.getByText("Note not sent", { exact: true }).waitFor();
    await button("Retry note").waitFor();
    assert.equal(await message.inputValue(), "Synthetic test " + width);
    const result = page.waitForResponse(
      (res) => new URL(res.url()).pathname === "/api/feedback",
    );
    await button("Retry note").click();
    const response = await result;
    assert.equal(response.status(), 201);
    assert.equal(notes.length, 2);
    assert.deepEqual(notes[0], notes[1]);
    assert.notEqual(notes[0].id, requests[0].id);
    assert.deepEqual(response.request().postDataJSON(), {
      id: notes[0].id,
      kind: "feedback",
      message: "Synthetic test " + width,
    });
    for (const key of ["cookie", "authorization", "referer"])
      assert.equal(await response.request().headerValue(key), null);
    await page.getByText("Note received. Thank you!").waitFor();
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
        .filter(
          (req) =>
            !req.url().endsWith("/api/feedback") &&
            !req.url().endsWith("/api/feedback/rating"),
        )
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
