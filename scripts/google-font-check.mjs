import { exportTrigger, exportDialog, selectFormat, setDisclosure, assertRevoked } from "./export-dialog-helpers.mjs";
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
    children: [{ id: "font-probe", type: "header", text: "Avery Example", typography: { font: "Inter", weight: 700 } },
      { id: "font-paragraph", type: "paragraph", text: "Synthetic career profile. Bolts and buses." }],
  });
  const draft = drafts.find((item) => item.name === "Fictional Google Font Smoke");
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  let fontCalls = 0;
  let writes = 0;
  page.on("request", request => { if (request.url().endsWith("/api/draft_save")) writes++; });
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
  const manage = page.getByRole("button", { name: "Manage fonts", exact: true });
  const dialog = page.getByRole("dialog", { name: "Manage fonts", exact: true });
  const chooser = dialog.getByRole("button", { name: /^Google font: / });
  const openManager = async () => { await manage.click(); await dialog.waitFor(); };
  const closeManager = async () => { await dialog.getByRole("button", { name: "Done", exact: true }).click(); await dialog.waitFor({ state: "hidden" }); };
  await openManager();
  const usage = dialog.locator(".document-fonts");
  await usage.getByRole("button", { name: "Font assignments & licenses", exact: true }).click();
  await usage.getByText("Inter", { exact: true }).waitFor();
  await usage.getByRole("button", { name: "1 block assignment", exact: true }).click();
  await usage.getByText("Avery Example", { exact: true }).waitFor();
  await chooser.click();
  const choices = dialog.getByRole("group", { name: "Font choices" });
  assert.equal(await choices.getByRole("button", { name: "Inherit", exact: true }).count(), 0);
  const initialCount = await choices.getByRole("button").count();
  assert.ok(initialCount <= 41, "The initial list mounts at most 40 families plus Show more");
  await choices.getByRole("button", { name: /^Show more/ }).click();
  const moreCount = await choices.getByRole("button").count();
  assert.ok(moreCount > initialCount && moreCount <= 81);
  const search = dialog.getByRole("searchbox", { name: "Search fonts", exact: true });
  await search.fill("NoFontByThisName");
  await choices.getByText("No matching fonts", { exact: true }).waitFor();
  assert.equal(await choices.getByRole("button").count(), 0);
  assert.equal(fontCalls, 0, "Browsing the full catalog does not fetch font metadata");
  await search.fill("Roboto");
  await choices.getByRole("button", { name: "Roboto", exact: true }).click();
  await page.waitForFunction(() => [...document.fonts].some((face) => face.family.includes("Roboto Resume") && face.status === "loaded"));
  assert.equal(fontCalls, 1, "Only the selected, non-bundled family should request metadata");
  await page.getByLabel("Font sample for Roboto").waitFor();
  assert.equal(writes, 0);
  assert.equal((await api("workspace", {})).drafts.find(item => item.id === draft.id).design.font, draft.design.font);
  await closeManager();
  const shownDefault = page.locator(".document-font-summary [data-slot=font-inventory-row] strong");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  assert.equal(await shownDefault.innerText(), draft.design.font);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  assert.equal(await shownDefault.innerText(), "Roboto");
  const saveDraft = page.waitForResponse(response => response.url().endsWith("/api/draft_save") && response.ok());
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await saveDraft;
  assert.equal(writes, 1);
  await page.reload();
  await page.getByRole("button", { name: "Design", exact: true }).click();
  await shownDefault.waitFor();
  assert.equal(await shownDefault.innerText(), "Roboto");
  const savedDraft = (await api("workspace", {})).drafts.find(item => item.id === draft.id);
  assert.equal(savedDraft.design.font, "Roboto");
  assert.equal(savedDraft.children[0].typography.font, "Inter");
  const body = page.locator(".preview-frame").first().getByText("Synthetic career profile. Bolts and buses.");
  assert.match(await body.evaluate((el) => getComputedStyle(el).fontFamily), /Roboto Resume/);
  await exportTrigger(page).click();
  const options=exportDialog(page);
  const download = options.getByRole("link", { name: "Download PDF",exact:true });
  await download.waitFor({timeout:90_000});
  const href = await download.getAttribute("href");
  assert.match(href, /^blob:/u);
  await setDisclosure(options,"Preview selected content");
  assert.equal(await options.getByRole("link", { name: "View final PDF" }).getAttribute("href"), href);
  const bytes = await page.evaluate(async (url) => Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer())), href);
  const path = join(dir, "font.pdf");
  writeFileSync(path, Buffer.from(bytes));
  const embedded = execFileSync("pdffonts", [path], { encoding: "utf8" });
  assert.match(embedded, /SourceSerif4/u, embedded);
  const pdfText = execFileSync("pdftotext", [path, "-"], { encoding: "utf8" });
  assert.match(pdfText, /Synthetic career profile\. Bolts and buses\./u);
  await options.getByRole("button",{name:"Close",exact:true}).click();
  await options.waitFor({state:"hidden"});
  await openManager();
  await chooser.click();
  await search.fill("Playfair Display");
  await choices.getByRole("button", { name: "Playfair Display", exact: true }).click();
  await closeManager();
  await page.getByText("Selected font unavailable · preview uses a fallback", { exact: true }).waitFor();
  await exportTrigger(page).click();
  await options.getByRole("button", { name: "Retry PDF export", exact: true }).waitFor({timeout:90_000});
  assert.equal(await options.getByRole("link", { name: "Download PDF" }).count(), 0);
  console.log("Google Fonts search loaded a selected family in preview and embedded the same fixture outlines in the PDF; failures never silently export the wrong font.");
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
