// Fictional guest and loopback account flows. Never start a hosted review.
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
    hasTouch: true,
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
  const gripRect = await grip.boundingBox();
  const targetRect = await profile.boundingBox();
  await page.mouse.move(gripRect.x + 10, gripRect.y + 10);
  await page.mouse.down();
  await page.mouse.move(targetRect.x + 10, targetRect.y + 2, { steps: 6 });
  const firstHeading = sheet.locator(".sheet-section").first();
  await firstHeading
    .filter({ hasText: "Experience" })
    .waitFor({ timeout: 5000 });
  await capture(page, "reorder-before-release");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await firstHeading.filter({ hasText: "Profile" }).waitFor({ timeout: 5000 });
  await experience.hover();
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
  // Add real content and move it into a different section without opening Fields.
  await profile.hover();
  await grip.click();
  await page
    .locator(".write-options")
    .getByRole("button", { name: "Paragraph", exact: true })
    .click();
  await input.fill("Built reliable software.");
  await button("Done").click();
  const paragraph = sheet
    .getByText("Built reliable software.", { exact: true })
    .first();
  const education = sheet
    .locator(".sheet-section")
    .filter({ hasText: "Education" });
  await paragraph.hover();
  const from = await grip.boundingBox();
  const to = await education.boundingBox();
  await page.mouse.move(from.x + 12, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 6 });
  await page
    .locator('.writer-ghost[data-state="ready"]')
    .filter({ hasText: "inside Education" })
    .waitFor({ timeout: 3000 });
  await page.mouse.up();
  assert((await paragraph.boundingBox()).y > (await education.boundingBox()).y);
  await paragraph.click();
  await page.keyboard.press("Control+z");
  await page.waitForFunction(
    () =>
      document.querySelector(".sheet-paragraph")?.getBoundingClientRect().top <
      Array.from(document.querySelectorAll(".sheet-section"))
        .find((el) => el.textContent === "Education")
        ?.getBoundingClientRect().top,
    undefined,
    { timeout: 5000 },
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
  await button("Sign in to review").waitFor();
  await name.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Lee");
  assert.equal(await name.textContent(), "Jordan Taylor Lee");

  const toolbar = page.getByRole("group", { name: "Format resume text" });
  await toolbar.waitFor({ timeout: 5000 });
  await page.keyboard.press("Control+a");
  await toolbar.getByRole("button", { name: "Underline", exact: true }).click();
  await name.locator("u").waitFor({ timeout: 5000 });
  assert.equal(await name.locator("u").textContent(), "Jordan Taylor Lee");
  assert.equal(
    await page.evaluate(() => getSelection().toString()),
    "Jordan Taylor Lee",
  );
  await toolbar.getByRole("button", { name: "Link", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Link", exact: true })
    .fill("https://example.com");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  assert.equal(
    await name.locator("a").getAttribute("href"),
    "https://example.com",
  );
  await page.keyboard.press("End");
  await toolbar.getByRole("button", { name: "Italic", exact: true }).click();
  await page.keyboard.type(" IV");
  assert.equal(await name.locator("em").textContent(), " IV");
  assert.equal(await name.textContent(), "Jordan Taylor Lee IV");
  await page.keyboard.press("Escape");
  await toolbar.waitFor({ state: "hidden", timeout: 5000 });
  await page.keyboard.type("!");
  assert.equal(await name.textContent(), "Jordan Taylor Lee IV!");
  await toolbar.waitFor({ timeout: 5000 });
  await page.setViewportSize({ width: 390, height: 820 });
  await button("Preview").click();
  await name.waitFor();
  await capture(page, "write-mobile");
  const add = button("Add content");
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 820 });
    await page.waitForFunction(
      () =>
        document.querySelector(".preview-frame").getBoundingClientRect()
          .width <= innerWidth,
    );
    const paper = await sheet.boundingBox();
    for (const control of [button("Show fields"), add]) {
      const box = await control.boundingBox();
      assert(box.y + box.height <= paper.y, "Control covers paper at " + width);
    }
    await add.tap();
    assert.equal(await add.getAttribute("aria-expanded"), "true");
    await add.tap();
    const rect = await name.boundingBox();
    await page.touchscreen.tap(rect.x + 2, rect.y + rect.height / 2);
    assert(
      await name.evaluate(
        (el) =>
          document.activeElement === el &&
          el.contains(window.getSelection()?.anchorNode),
      ),
      "First letter inaccessible at " + width,
    );
    assert.equal(await add.getAttribute("aria-expanded"), "false");
    await capture(page, "name-tap-" + width);
  }
  await button("Show fields").tap();
  await page.locator(".pane").first().waitFor();
  assert.deepEqual(writes, []);

  // Review requires an account. Use the local dev workspace in a fresh context.
  const response = await fetch(new URL("/api/workspace", origin), {
    method: "POST",
    headers: {
      Authorization: "Bearer dev",
      "Content-Type": "application/json",
      Origin: origin.origin,
    },
    body: "{}",
  });
  assert(response.ok);
  const draft = (await response.json()).drafts[0];
  const owner = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  owner.on("request", (r) => {
    if (
      new URL(r.url()).pathname.startsWith("/api/reviews/") &&
      r.method() !== "GET"
    )
      writes.push(r.url());
  });
  await owner.goto(new URL("/resumes/" + draft.id, origin).href);
  await owner.getByRole("button", { name: "Review", exact: true }).click();
  const inspector = owner.getByRole("complementary", { name: "Resume review" });
  await inspector.waitFor();
  const fullName = owner
    .locator('.preview-frame [data-write-id][aria-label="Full name"]')
    .first();
  await fullName.click();
  await owner.keyboard.press("Control+a");
  await owner.keyboard.type("Jordan Taylor Lee");
  assert.equal(await fullName.textContent(), "Jordan Taylor Lee");
  assert(await inspector.isVisible());
  await capture(owner, "write-review");
  assert.deepEqual(writes, []);
} finally {
  await browser.close();
}
