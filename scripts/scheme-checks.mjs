import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const url = new URL(process.env.BASE_URL);
assert.equal(url.hostname, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ colorScheme: "light", viewport: {width: 1440, height: 900}, reducedMotion: "reduce" });
  await page.goto(url.href);
  const button = name => page.getByRole("button", {name, exact: true});
  const click = name => button(name).click();
  const dialog = page.getByRole("dialog", {name: "Settings"});
  page.setDefaultTimeout(10000);
  const sheet = page.locator(".resume-sheet").first();
  await sheet.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const paper = () => sheet.evaluate(el => {
    const style = getComputedStyle(el);
    return [style.backgroundColor, style.color, el.offsetWidth, el.offsetHeight, el.innerText];
  });
  const capture = async name => {
    if (!process.env.SCHEME_SCREENSHOTS) return;
    await page.waitForTimeout(500);
    await page.screenshot({path: process.env.SCHEME_SCREENSHOTS + "/" + name + ".png"});
  };
  await capture("resume-grove");
  const original = await paper();
  const accent = () => page.locator(".shell").evaluate(el => getComputedStyle(el).getPropertyValue("--primary").trim());
  assert.equal(await accent(), "#006653");
  await click("Settings");
  await dialog.waitFor();
  await capture("appearance");
  await page.emulateMedia({colorScheme: "dark"});
  await page.waitForSelector(".shell.dark");
  await click("Light");
  await click("Paper");
  assert.equal(await accent(), "#184de7");
  await click("Orchid");
  await click("Compact");
  await click("Close settings");
  assert.equal(await accent(), "#802b72");
  await page.getByRole("button", { name: "Dark mode" }).click();
  assert.equal(await accent(), "#ffa980");
  assert.deepEqual(await paper(), original);
  await capture("resume-orchid");
  await page.reload();
  await click("Settings");
  for (const name of ["Orchid", "Compact", "Dark"]) {
    assert.equal(await button(name).getAttribute("aria-pressed"), "true");
  }
  await click("Reset to defaults");
  for (const name of ["Grove", "Comfortable", "System"]) {
    assert.equal(await button(name).getAttribute("aria-pressed"), "true");
  }
  await page.keyboard.press("Escape");
  await page.setViewportSize({width: 320, height: 650});
  await click("Open navigation");
  await click("Settings");
  await dialog.waitFor();
  assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("Escape");
  await button("Close navigation").waitFor();
  console.log("Scheme switching, paper isolation and persistence passed");
} finally {
  await browser.close();
}
