// All publication and restore exercises use only a fresh fictional loopback DB.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright-core";
import { publicationPdf } from "../test/fixtures/publication-pdf.mjs";
const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(30000);
  page.on("pageerror", error => console.error("History browser error:", error.message));
  const api = async (key, args = {}) => {
    const response = await page.request.post(new URL("/api/" + key, base).href, {
      headers: { Authorization: "Bearer dev", Origin: base.origin }, data: args,
    });
    assert(response.ok(), await response.text());
    return response.json();
  };
  const first = (await api("workspace")).drafts[0];
  assert(first?.id && first.revision);
  const draftInput = (draft, children) => ({
    id: draft.id, revision: draft.revision, name: draft.name,
    folderId: draft.folderId, design: draft.design, photo: draft.photo, children,
  });
  const secondChildren = structuredClone(first.children);
  secondChildren[1].children[0].text = "Fictional previously saved summary";
  const second = (await api("draft_save", draftInput(first, secondChildren))).drafts[0];
  const slug = "history-ui-fixture";
  await api("publish", { id: second.id, revision: second.revision, slug, pdfBase64: btoa(publicationPdf("Fictional old PDF")) });
  const thirdChildren = structuredClone(second.children);
  thirdChildren[1].children[0].text = "Fictional current summary";
  const current = (await api("draft_save", draftInput(second, thirdChildren))).drafts[0];
  const revision = second.revision;
  const pin = "?revision=" + revision + "&draft=" + second.id;

  await page.goto(new URL("/resumes/" + current.id, base).href);
  const tabs = page.locator(".tabs");
  await tabs.waitFor({ timeout: 120000 });
  console.log("History tabs:", await tabs.innerText());
  await tabs.getByRole("button", { name: /^History/u }).click({ timeout: 60000 });
  const timeline = page.locator('[data-slot="revision-timeline"]');
  const row = value => timeline.locator('[data-slot="revision-row"]').filter({
    has: page.getByText("v" + value, { exact: true }),
  });
  await row(revision).waitFor({ timeout: 30000 });
  console.log("Timeline visible");
  await timeline.getByText("Today", { exact: true }).waitFor();
  assert(await row(revision).locator('[data-slot="revision-select"]').evaluate(el => {
    const label = el.firstElementChild;
    return label && Math.abs(label.getBoundingClientRect().left - el.getBoundingClientRect().left) <= 2;
  }), "legacy workspace styles must not center revision labels");
  await row(revision).getByText("Published", { exact: true }).waitFor();
  const openLink = row(revision).getByRole("link", { name: "Open published revision " + revision });
  const download = row(revision).getByRole("link", { name: "Download published revision " + revision });
  await openLink.waitFor();
  assert.equal(await openLink.getAttribute("href"), "/r/" + slug + pin);
  assert.equal(await download.getAttribute("href"), "/api/public/" + slug + "/pdf" + pin);
  assert.equal(await row(first.revision).getByRole("link", { name: /published/u }).count(), 0);
  await row(revision).locator('[data-slot="revision-select"]').click();
  const card = page.locator(".history-preview-bar");
  await card.getByText("Revision " + revision, { exact: true }).waitFor();
  await card.getByText("Read only", { exact: true }).waitFor();
  const preview = page.locator(".canvas .resume-sheet:visible").first();
  await preview.getByText("Fictional previously saved summary", { exact: true }).waitFor();
  assert.equal(await preview.getByText("Fictional current summary", { exact: true }).count(), 0);
  assert.equal((await api("workspace")).drafts[0].revision, current.revision);
  if (process.env.HISTORY_SCREENSHOTS) await page.screenshot({ path: process.env.HISTORY_SCREENSHOTS + "/history-desktop.png" });
  await page.getByRole("button", { name: "Export resume" }).click();
  const exportDialog = page.getByRole("dialog", { name: "Export resume" });
  await exportDialog.getByText("Saved revision " + revision + ". Export does not save or publish.", { exact: true }).waitFor();
  assert.equal(await exportDialog.getByRole("button", { name: "Save draft first" }).count(), 0);
  const downloadAction = exportDialog.getByRole("link", { name: "Download PDF", exact: true });
  await downloadAction.waitFor();
  const [pdf] = await Promise.all([page.waitForEvent("download"), downloadAction.click()]);
  const extracted = spawnSync("pdftotext", [await pdf.path(), "-"], { encoding: "utf8" });
  assert.equal(extracted.status, 0, extracted.stderr);
  assert.match(extracted.stdout, /Fictional previously saved summary/u);
  assert.doesNotMatch(extracted.stdout, /Fictional current summary/u);
  assert.equal((await api("workspace")).drafts[0].revision, current.revision);
  await page.keyboard.press("Escape");
  await exportDialog.waitFor({ state: "hidden" });
  await card.getByRole("button", { name: "Restore", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: "Restore revision" });
  await confirmation.waitFor();
  await confirmation.getByRole("button", { name: "Load revision", exact: true }).click();
  await confirmation.waitFor({ state: "hidden" });
  await page.getByText("Unsaved changes", { exact: true }).first().waitFor();
  assert.equal((await api("workspace")).drafts[0].revision, current.revision, "restore edits remain private until explicitly saved");
  await page.getByRole("button", { name: "Resume actions for " + current.name, exact: true }).click();
  await page.getByRole("menuitem", { name: "Discard edits", exact: true }).click();
  await tabs.getByRole("button", { name: /^History/u }).click({ timeout: 60000 });
  await row(revision).waitFor();

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 750 });
    await row(revision).locator('[data-slot="revision-select"]').click();
    await card.getByRole("button", { name: "Back to history" }).waitFor();
    assert(await card.isVisible());
    assert(await card.getByRole("button", { name: "Back to history" }).isVisible());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "history preview must not overflow phone");
    if (process.env.HISTORY_SCREENSHOTS) await page.screenshot({ path: process.env.HISTORY_SCREENSHOTS + "/history-mobile-preview-" + width + ".png" });
    await card.getByRole("button", { name: "Back to history" }).click();
    await row(revision).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "timeline must not overflow phone");
    if (process.env.HISTORY_SCREENSHOTS) await page.screenshot({ path: process.env.HISTORY_SCREENSHOTS + "/history-mobile-timeline-" + width + ".png" });
  }

  // A formerly valid exact public path fails closed once republished; no
  // fallback to the new content during either SSR or client hydration.
  await page.setViewportSize({ width: 1100, height: 850 });
  const publicPage = new URL("/r/" + slug + pin, base).href;
  assert.equal((await page.goto(publicPage)).status(), 200);
  await page.getByRole("link", { name: "Download PDF" }).waitFor();
  await api("publish", { id: current.id, revision: current.revision, slug, pdfBase64: btoa(publicationPdf("Fictional new PDF")) });
  assert.equal((await page.goto(publicPage)).status(), 404);
  await page.getByRole("heading", { name: "Resume not found" }).waitFor();
  assert.equal(await page.getByText("Fictional current summary", { exact: true }).count(), 0);
  assert.equal((await page.goto(new URL("/r/" + slug, base).href)).status(), 200);
  await page.getByRole("link", { name: "Download PDF" }).waitFor();
  console.log("History timeline, signed-in restore, desktop/mobile and public pin checks passed");
} finally {
  await browser.close();
}
