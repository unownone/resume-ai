// Reproducible browser/PDF smoke check; no real candidate data or upstream traffic.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname));
const dir = mkdtempSync(join(tmpdir(), "resume-font-pdf-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
const fontsUrl = "https://fonts.gstatic.com/s/roboto/v51/integration.woff";
const syntheticOutlines = new URL("../node_modules/@fontsource/source-serif-4/files/source-serif-4-latin-400-normal.woff", import.meta.url).pathname;
try {
  const api = (key, body) => fetch(new URL("/api/" + key, origin), {
    method: "POST", headers: { Authorization: "Bearer dev", "Content-Type": "application/json" }, body: JSON.stringify(body),
  }).then(async r => { assert.ok(r.ok, await r.clone().text()); return r.json(); });
  const state = await api("workspace", {});
  const { drafts } = await api("draft_save", {
    name: "Fictional Google Font Smoke", folderId: state.folders[0].id, design: state.templates[0].design,
    children: [{ id: "font-probe", type: "header", text: "Avery Example" },
      { id: "font-paragraph", type: "paragraph", text: "Synthetic career profile. Bolts and buses." }],
  });
  const draft = drafts.find((item) => item.name === "Fictional Google Font Smoke");
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  let fontCalls = 0;
  await page.route("**/api/google-font?*", async (route) => {
    fontCalls++;
    const name = new URL(route.request().url()).searchParams.get("family");
    if (name === "Playfair Display") return route.fulfill({ status: 502, json: { error: "Fixture unavailable" } });
    assert.equal(name, "Roboto");
    await route.fulfill({ json: { faces: [{ style: "normal", weight: 400, src: fontsUrl }] } });
  });
  await page.route(fontsUrl, route => route.fulfill({
    path: syntheticOutlines, contentType: "font/woff", headers: { "Access-Control-Allow-Origin": "*" },
  }));
  await page.goto(new URL("/?draft=" + draft.id, origin).href);
  await page.getByRole("button", { name: "Design", exact: true }).click();
  assert.equal(fontCalls, 0);
  await page.getByRole("searchbox", { name: "Search Google Fonts", exact: true }).fill("Roboto");
  await page.getByRole("combobox", { name: "Google font", exact: true }).selectOption("Roboto");
  await page.waitForFunction(() => [...document.fonts].some((face) => face.family.includes("Roboto Resume") && face.status === "loaded"));
  assert.equal(fontCalls, 1, "Only the selected, non-bundled family should request metadata");
  const body = page.locator(".preview-frame").first().getByText("Synthetic career profile. Bolts and buses.");
  assert.match(await body.evaluate((el) => getComputedStyle(el).fontFamily), /Roboto Resume/);
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  const download = page.getByRole("link", { name: "Download PDF" });
  await download.waitFor();
  const href = await download.getAttribute("href");
  assert.match(href, /^blob:/u);
  assert.equal(await page.getByRole("link", { name: "View final PDF" }).getAttribute("href"), href);
  const bytes = await page.evaluate(async (url) => Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer())), href);
  const path = join(dir, "font.pdf");
  writeFileSync(path, Buffer.from(bytes));
  const embedded = execFileSync("pdffonts", [path], { encoding: "utf8" });
  assert.match(embedded, /SourceSerif4/u, embedded);
  const pdfText = execFileSync("pdftotext", [path, "-"], { encoding: "utf8" });
  assert.match(pdfText, /Synthetic career profile\. Bolts and buses\./u);
  await page.getByRole("searchbox", { name: "Search Google Fonts", exact: true }).fill("Playfair Display");
  await page.getByRole("combobox", { name: "Google font", exact: true }).selectOption("Playfair Display");
  await page.getByText("Selected font unavailable · preview uses a fallback", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Export PDF", exact: true }).click();
  await page.getByRole("button", { name: "Retry PDF export", exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Download PDF" }).count(), 0);
  console.log("Google Fonts search loaded a selected family in preview and embedded the same fixture outlines in the PDF; failures never silently export the wrong font.");
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
