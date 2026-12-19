import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
const api = async (path, body) => {
  const response = await fetch(new URL("/api/" + path, origin), {
    method: "POST",
    headers: { Authorization: "Bearer dev", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.ok(response.ok, await response.clone().text());
  return response.json();
};
const ws = await api("workspace", {});
const name = "Spacing fixture";
const design = { font: "Inter", size: 10, gap: 8, margin: 9, align: "left", color: "#004436", paper: "A4" };
const children = [{ id: "spacing-name", type: "header", text: "Fictional Applicant" }, {
  id: "spacing-header", type: "section", text: "Fictional section",
  typography: { letterSpacing: -.07, spaceBefore: 0, tabWidth: 96.5 },
  children: [
    { id: "spacing-child", type: "paragraph", text: "Inherits only tracking" },
    { id: "spacing-override", type: "paragraph", text: "Explicit second value", typography: { letterSpacing: .16, spaceBefore: 4.5 } },
    { id: "tab-short", type: "paragraph", text: "Tool\tAlpha" },
    { id: "tab-wide", type: "paragraph", text: "Longer label\tBeta" },
  ],
}];
const result = await api("draft_save", { name, folderId: ws.folders[0].id, design, children });
const draft = result.drafts.find((d) => d.name === name);
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: {width: 1400, height: 1000} });
  await page.goto(new URL("?draft=" + draft.id, origin).href, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.locator('.preview-frame [data-block-id="spacing-child"]').waitFor({ timeout: 60_000 });
  const near = (expected, actual, tolerance = .02) => assert(Math.abs(expected - actual) < tolerance, expected + " vs " + actual);
  const base = 96 / 72;
  for (const [id, space, tracking] of [["spacing-header", 0, -.07], ["spacing-child", 8 * .48, -.07], ["spacing-override", 4.5, .16]]) {
    const target = page.locator('.preview-frame [data-block-id="' + id + '"]');
    const value = await target.evaluate((el) => {
      const style = getComputedStyle(el);
      return { before: parseFloat(style.marginTop), tracking: parseFloat(style.letterSpacing) };
    });
    near(value.before, space * base);
    near(value.tracking, tracking * base);
  }
  const runs = await page.evaluate(async (value) => {
    const { capturePrintPages } = await import("/web/Preview.tsx");
    return (await capturePrintPages(value)).flatMap((page) => page.text);
  }, draft);
  const probe = runs.find((run) => run.text === "Explicit second value");
  assert(probe, "Selectable PDF plan text missing");
  near(probe.spacing, .16);
  const alpha = runs.find((run) => run.text === "Alpha");
  const beta = runs.find((run) => run.text === "Beta");
  const label = runs.find((run) => run.text === "Tool");
  assert(alpha && beta && label, "Tabs must preserve separate text at the measured origins");
  near(alpha.x, beta.x, .08);
  near(alpha.x - label.x, 96.5, .08);
  console.log("Editable tracking is inherited; spacing before stays local and the PDF plan keeps tracking.");
} finally { await browser.close(); }
