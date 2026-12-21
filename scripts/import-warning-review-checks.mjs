import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
async function api(key, body) {
  const response = await fetch(new URL("/api/" + key, origin), { method: "POST",
    headers: { Authorization: "Bearer dev", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json();
  assert(response.ok, JSON.stringify(result));
  return result;
}
const row = (sourceId, kind, text, options = {}) => ({ sourceId, kind, page: 1, runs: [{ text }], ...options });
const ambiguousUrl = "https://example.invalid/unconfirmed";
const verifiedUrl = "https://example.com/confirmed";
const font = "Fictional Unknown Serif";
const name = "Fictional scope review";
const rows = [
  row("name", "header", "Alex Example"),
  row("work", "experience-heading", "Experience"),
  row("employer", "employer", "Fictional Studio"),
  row("role-one", "role", "Research Engineer", {
    observedFont: font, date: { text: "2020–2021", basis: "ambiguous" },
    runs: [{ text: "Research Engineer", link: { href: ambiguousUrl, evidence: "ambiguous" } }],
  }),
  row("bullet-one", "bullet", "Worked on synthetic fixtures."),
  row("role-two", "role", "Platform Engineer", {
    date: { text: "2022–2023", basis: "explicit-field" },
    runs: [{ text: "Platform Engineer", link: { href: verifiedUrl, evidence: "explicit-source" } }],
  }),
  row("bullet-two", "bullet", "Maintained fictional checks."),
];
const baseline = await api("workspace", {});
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 }, reducedMotion: "reduce" });
  await page.goto(new URL("/resumes", origin).href);
  await page.getByRole("button", { name: "Import", exact: true }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Import resume" });
  await dialog.getByLabel("Extracted resume evidence").setInputFiles({
    name: "fictional-review.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "pdf", rows })),
  });
  await dialog.getByText("1 sections", { exact: true }).waitFor();
  await dialog.getByText("Blocks per section", { exact: true }).click();
  await dialog.getByText("Experience: 5 blocks", { exact: true }).waitFor();

  const preview = dialog.getByRole("complementary", { name: "Page preview" });
  const reset = preview.getByRole("button", { name: /Reset zoom/ });
  const initial = Number.parseInt(await reset.getAttribute("aria-label"), 10);
  assert(Number.isFinite(initial) && initial < 200);
  const zoom = preview.getByRole("button", { name: "Zoom in", exact: true });
  await zoom.focus();
  assert.equal(await zoom.evaluate(element => element === document.activeElement), true);
  await page.keyboard.press("Enter");
  await preview.getByRole("button", { name: (initial + 10) + "% · Reset zoom" }).waitFor();
  await reset.focus();
  await page.keyboard.press("Enter");
  await preview.getByRole("button", { name: initial + "% · Reset zoom" }).waitFor();

  const warning = (code) => dialog.getByRole("list", { name: "Import warnings" }).locator("details").filter({
    hasText: new RegExp("Page 1.*role-one.*" + code, "u"),
  });
  const fontWarning = warning("observed font not in catalog");
  await fontWarning.locator("summary").press("Enter");
  await fontWarning.getByText(font, { exact: true }).waitFor();
  await fontWarning.getByText(/configured\)/u).waitFor();
  await fontWarning.getByText(/source font is not applied/u).waitFor();
  const dateWarning = warning("date unconfirmed");
  await dateWarning.locator("summary").click();
  await dateWarning.getByText("2020–2021", { exact: true }).waitFor();
  await dateWarning.getByText(/Shown as text: Research Engineer 2020–2021/u).waitFor();
  await dateWarning.getByText(/No separate role date is assigned/u).waitFor();
  const linkWarning = warning("link unconfirmed");
  await linkWarning.locator("summary").click();
  await linkWarning.getByText(ambiguousUrl, { exact: true }).waitFor();
  await linkWarning.getByText("No clickable target", { exact: true }).waitFor();
  assert.equal(await linkWarning.getByRole("link").count(), 0, "Unverified source URL is plain text");
  const editor = dialog.getByRole("textbox", { name: "Evidence JSON" });
  await linkWarning.getByRole("button", { name: "Edit this source evidence" }).press("Enter");
  assert.equal(await editor.evaluate(element => element === document.activeElement), true);

  await dialog.getByRole("checkbox", { name: /reviewed the candidate/i }).check();
  await linkWarning.getByRole("button", { name: "Omit this link target" }).press("Enter");
  assert.equal(await editor.evaluate(element => element === document.activeElement), true);
  assert.equal(await dialog.getByRole("button", { name: "Create private draft" }).count(), 0);
  const edited = JSON.parse(await editor.inputValue());
  assert.equal(edited.rows.find(item => item.sourceId === "role-one").runs[0].link, undefined);
  assert.equal(edited.rows.find(item => item.sourceId === "role-two").runs[0].link.href, verifiedUrl);
  await dialog.getByRole("button", { name: "Review corrected evidence" }).press("Enter");
  await dialog.getByText("1 sections", { exact: true }).waitFor();
  assert.equal(await warning("link unconfirmed").count(), 0);
  assert.equal(await dialog.getByRole("checkbox", { name: /reviewed the candidate/i }).isChecked(), false);
  assert.equal((await api("workspace", {})).drafts.length, baseline.drafts.length);

  await dialog.getByRole("textbox", { name: "Draft name" }).fill(name);
  await dialog.getByRole("checkbox", { name: /reviewed the candidate/i }).check();
  const verified = page.waitForResponse(response => response.url().endsWith("/api/draft_verify") && response.ok());
  await dialog.getByRole("button", { name: "Create private draft" }).press("Enter");
  const exact = await (await verified).json();
  assert.equal(exact.matches, true);
  await page.getByRole("status").filter({ hasText: "Private draft created and verified" }).waitFor();
  const final = await api("workspace", {});
  assert.equal(final.drafts.length, baseline.drafts.length + 1);
  const saved = final.drafts.find(draft => draft.name === name);
  assert.equal(saved.id, exact.id);
  assert.equal(saved.revision, exact.revision);
  assert.equal(saved.publishedRevision ?? null, null);
  assert.equal(saved.slug ?? null, null);
  const { draft } = await api("resume_preview", { id: saved.id, revision: saved.revision });
  const flatten = nodes => nodes.flatMap(node => [node, ...flatten(node.children ?? [])]);
  const persisted = flatten(draft.children);
  const first = persisted.find(node => node.type === "role" && node.text.startsWith("Research Engineer"));
  const second = persisted.find(node => node.type === "role" && node.text === "Platform Engineer");
  assert.equal(first.text, "Research Engineer 2020–2021");
  assert.equal(first.dates, undefined);
  assert.equal(first.richText[0].href, undefined);
  assert.equal(first.typography?.font, undefined);
  assert.equal(second.dates, "2022–2023");
  assert.equal(second.richText[0].href, verifiedUrl);
  await page.goto(new URL("/resumes/" + encodeURIComponent(saved.id), origin).href);
  const retainedLink = page.getByRole("link", { name: "Platform Engineer", exact: true }).first();
  await retainedLink.waitFor();
  assert.equal(await retainedLink.getAttribute("href"), verifiedUrl);
  console.log("Import warning review: keyboard zoom and fit reset, section counts, before/after evidence and omission, and exact private revision verified.");
} finally { await browser.close(); }
