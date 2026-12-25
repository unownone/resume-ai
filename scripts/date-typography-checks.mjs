import { exportTrigger, exportDialog, selectFormat, setDisclosure, assertRevoked } from "./export-dialog-helpers.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
const tmp = mkdtempSync(join(tmpdir(), "resume-date-font-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  async function api(name, body) {
    const r = await fetch(new URL("/api/" + name, origin), {
      method: "POST", headers: { authorization: "Bearer dev", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert(r.ok, await r.clone().text());
    return r.json();
  }
  const workspace = await api("workspace", {});
  const name = "Fictional independent date font";
  const { drafts } = await api("draft_save", {
    name, folderId: workspace.folders[0].id,
    design: { font: "Inter", size: 10, gap: 7, margin: 16, paper: "A4", align: "left", color: "#884444",
      typography: { date: { font: "Source Serif 4", size: 10.91, italic: true } } },
    children: [
      { id: "date-verify-header", type: "header", text: "Avery Example" },
      { id: "split-date", type: "role", text: "Fictional Engineer", dates: "2020–2025" },
    ],
  });
  const draft = drafts.find((item) => item.name === name);
  assert.equal(draft.design.typography.date.font, "Source Serif 4");
  await page.goto(new URL("?draft=" + draft.id, origin).href, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const role = page.locator(".preview-frame .resume-sheet .sheet-role").first();
  const dates = role.locator(".sheet-dates");
  await dates.waitFor({ timeout: 60_000 }).catch(async (error) => {
    throw new Error("No rendered role date: " + (await page.locator("body").innerText()).slice(0, 250), { cause: error });
  });
  assert.match(await role.evaluate((el) => getComputedStyle(el).fontFamily), /Inter Resume/u);
  assert.match(await dates.evaluate((el) => getComputedStyle(el).fontFamily), /Source Serif 4 Resume/u);
  const ink = await page.evaluate(async (value) => {
    const { capturePrintPages } = await import("/web/Preview.tsx");
    return (await capturePrintPages(value)).flatMap((entry) => entry.text).find((run) => run.text === "2020–2025");
  }, draft);
  assert.equal(ink.italic, true);
  assert.match(ink.family, /Source Serif 4 Resume/u);
  assert(Math.abs(ink.fontSize - 10.91) < .01);
  assert.equal(ink.align, "right");
  await exportTrigger(page).click();
  const download = exportDialog(page).getByRole("link", { name: "Download PDF",exact:true });
  await download.waitFor({timeout:90_000});
  const bytes = await page.evaluate(async (href) => Array.from(new Uint8Array(await (await fetch(href)).arrayBuffer())), await download.getAttribute("href"));
  const pdf = join(tmp, "resume.pdf");
  writeFileSync(pdf, Buffer.from(bytes));
  const fonts = execFileSync("pdffonts", [pdf], { encoding: "utf8" });
  assert.match(fonts, /SourceSerif4.*Italic/u);
  assert.match(fonts, /Inter/u);
  const output = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" });
  assert.match(output, /Fictional Engineer\s+2020–2025/u);
  await exportDialog(page).getByRole("button", { name: "Close", exact: true }).click();
  await exportDialog(page).waitFor({state:"hidden"});

  await page.getByRole("button", { name: "Design", exact: true }).click();
  const typography = page.getByRole("button", { name: /^Typography/ });
  assert.equal(await typography.getAttribute("aria-expanded"), "true", "Typography opens by default");
  await page.getByRole("button", { name: "Text styles", exact: true }).click();
  const dateFont = page.getByRole("button", { name: "Date font: Source Serif 4", exact: true });
  await dateFont.waitFor();
  await dateFont.click();
  await page.getByRole("group", { name: "Font choices" }).getByRole("button", { name: "Inherit", exact: true }).click();
  assert.match(await dates.evaluate((el) => getComputedStyle(el).fontFamily), /Inter Resume/u);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.waitForFunction(async (id) => {
    const r = await fetch("/api/workspace", {
      method: "POST", headers: { authorization: "Bearer dev", "content-type": "application/json" }, body: "{}",
    });
    return r.ok && (await r.json()).drafts.some((d) =>
      d.id === id && d.design.typography?.date?.size === 10.91 && d.design.typography?.date?.font === undefined);
  }, draft.id);
  console.log("Independent date family verified in editor, PDF, and saved inheritance.");
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
