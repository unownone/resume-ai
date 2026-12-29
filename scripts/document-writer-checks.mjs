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
  const write = page.getByRole("button", { name: "Write", exact: true });
  await write.click();
  const field = (name) =>
    page.locator('.writing-field[aria-label="' + name + '"]').first();
  await field("Full name").fill("Alex Morgan");
  await field("Employer").fill("Studio North");
  await page.keyboard.press("Enter");
  await field("Role title").fill("Engineer");
  await page.locator(".writing-dates").fill("2024");
  await field("Bullet").click();
  await page.keyboard.type("Reduced waiting time");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Launched a service");
  assert.equal(
    await page.locator('.writing-field[aria-label="Bullet"]').count(),
    2,
  );
  await capture(page, "write-desktop");
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await field("Employer").fill("Studio East");
  await capture(page, "write-review");
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 820 });
  await capture(page, "write-mobile");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await page
    .locator(".resume-sheet")
    .first()
    .getByText("Studio East")
    .waitFor();
  await page
    .locator(".resume-sheet")
    .first()
    .locator("strong")
    .filter({ hasText: "Reduced waiting time" })
    .waitFor();
  assert.deepEqual(writes, []);
} finally {
  await browser.close();
}
