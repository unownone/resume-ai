import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const url = new URL(process.env.BASE_URL);
assert.equal(url.hostname, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    colorScheme: "light",
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  // A stale saved scheme from the previous release must not affect the new UI.
  await page.addInitScript(() => {
    if (!localStorage.getItem("destiny-scheme"))
      localStorage.setItem("destiny-scheme", "orchid");
  });
  const response = await page.request.post(new URL("/api/workspace", url).href, {
    headers: { Authorization: "Bearer dev", Origin: url.origin },
    data: {},
  });
  assert(response.ok(), await response.text());
  const workspace = await response.json();
  assert(workspace.drafts.length, "Fictional seed draft required");
  await page.goto(new URL("/resumes/" + workspace.drafts[0].id, url).href);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  page.setDefaultTimeout(10000);
  const sheet = page.locator(".resume-sheet").first();
  await sheet.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const paper = () =>
    sheet.evaluate((el) => {
      const style = getComputedStyle(el);
      return [
        style.backgroundColor,
        style.color,
        el.offsetWidth,
        el.offsetHeight,
        el.innerText,
      ];
    });
  const capture = async (name) => {
    if (!process.env.SCHEME_SCREENSHOTS) return;
    await page.screenshot({
      path: process.env.SCHEME_SCREENSHOTS + "/" + name + ".png",
    });
  };
  await capture("resume-paper-light");
  const original = await paper();
  const shell = page.locator(".shell");
  const accent = () =>
    shell.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--primary").trim(),
    );
  assert.equal(await shell.getAttribute("data-scheme"), "paper");
  assert.equal(await accent(), "#184de7");
  await click("Settings");
  await dialog.waitFor();
  await capture("appearance-paper");
  assert.equal(await dialog.getByRole("button", { name: /grove|orchid/iu }).count(), 0);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForSelector(".shell.dark");
  assert.equal(await accent(), "#8faeff");
  await click("Light");
  assert.equal(await accent(), "#184de7");
  await click("Compact");
  await click("Dark");
  assert.equal(await accent(), "#8faeff");
  assert.equal(await shell.getAttribute("data-scheme"), "paper");
  await click("Close settings");
  assert.deepEqual(await paper(), original);
  await capture("resume-paper-dark");
  await page.reload();
  await click("Settings");
  for (const name of ["Compact", "Dark"]) {
    assert.equal(await button(name).getAttribute("aria-pressed"), "true");
  }
  await click("Reset to defaults");
  for (const name of ["Comfortable", "System"]) {
    assert.equal(await button(name).getAttribute("aria-pressed"), "true");
  }
  assert.equal(await shell.getAttribute("data-scheme"), "paper");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 320, height: 650 });
  await click("Open navigation");
  await page.locator(".destiny-sidebar-peek").getByRole("button", { name: "Settings", exact: true }).click();
  await dialog.waitFor();
  assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("Escape");
  await page.locator(".destiny-sidebar-peek").waitFor({ state: "detached" });
  await button("Open navigation").waitFor();
  console.log("Paper-only workspace, theme/density persistence, mobile drawer and authored page isolation passed");
} finally {
  await browser.close();
}
