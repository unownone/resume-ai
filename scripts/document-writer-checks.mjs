// Real product guest flow; only fictional editor data, no hosted review or API mutations.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const origin = new URL(process.env.BASE_URL);
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ["--no-sandbox"],
});
const output = process.env.REVIEW_SCREENSHOT_DIR;
if (output) mkdirSync(output, { recursive: true });
async function capture(page, name) {
  if (output)
    await page.screenshot({
      path: join(output, name + ".png"),
      animations: "disabled",
    });
}
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
    colorScheme: "light",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  const writes = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/") && r.method() !== "GET")
      writes.push(r.url());
  });
  await page.goto(new URL("/resumes/new?guest-test", origin).href, {
    waitUntil: "domcontentloaded",
    timeout: 90000,
  });
  const create = page.getByRole("dialog", { name: "New draft" });
  await create
    .getByRole("textbox", { name: "Name" })
    .fill("Fictional platform engineer");
  await create.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
  await page.getByText("Guest draft", { exact: true }).waitFor();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const sheet = page.locator(".preview-frame .resume-sheet").first();
  const layout = () =>
    sheet.evaluate((el) =>
      Array.from(el.querySelectorAll(".sheet-block")).map((x) => [
        x.offsetTop,
        x.offsetLeft,
        x.offsetWidth,
        x.offsetHeight,
        getComputedStyle(x).fontFamily,
        getComputedStyle(x).textAlign,
      ]),
    );
  await sheet.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const before = await layout();
  await button("Hide fields").click();
  await button("Show fields").waitFor();
  assert.deepEqual(await layout(), before);
  await page
    .locator(".write-options")
    .getByText("Full name", { exact: true })
    .click();
  const input = page.locator("#write-entry");
  await input.fill("Alex Morgan");
  await button("Done").click();
  const name = sheet.locator('[data-write-id][aria-label="Full name"]');
  await name.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Smith");
  assert.equal(await name.textContent(), "Alex Morgan Smith");
  const profile = sheet
    .locator(".sheet-section")
    .filter({ hasText: "Profile" });
  const experience = sheet
    .locator(".sheet-section")
    .filter({ hasText: "Experience" });
  await experience.hover();
  const grip = page.locator(".page-grip");
  await grip.waitFor({ timeout: 5000 });
  await capture(page, "write-desktop");
  await grip.dragTo(profile, {
    targetPosition: { x: 10, y: 2 },
    timeout: 6000,
  });
  assert.equal(
    await sheet.locator(".sheet-section").first().textContent(),
    "Experience",
  );
  await experience.hover();
  await grip.click({ timeout: 5000 });
  await page
    .locator(".write-options")
    .getByRole("button", { name: "Move down" })
    .click({ timeout: 5000 });
  assert.equal(
    await sheet.locator(".sheet-section").first().textContent(),
    "Profile",
  );
  await button("Show fields").click();
  await button("Hide fields").waitFor();
  await capture(page, "fields-expanded");
  await name.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Jordan Taylor");
  assert.equal(await name.textContent(), "Jordan Taylor");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+b");
  await name.locator("strong").waitFor();
  await button("Review").click();
  await name.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Lee");
  assert.equal(await name.textContent(), "Jordan Taylor Lee");
  await capture(page, "write-review");
  await button("Review").click();
  await page.setViewportSize({ width: 390, height: 820 });
  await button("Preview").click();
  await name.waitFor();
  await capture(page, "write-mobile");
  await button("Show fields").click();
  await page.locator(".pane").first().waitFor();
  assert.deepEqual(writes, []);
} finally {
  await browser.close();
}
