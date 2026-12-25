import { exportTrigger, exportDialog, selectFormat, setDisclosure, assertRevoked } from "./export-dialog-helpers.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname));
const api = async (call, args) => {
  const response = await fetch(new URL("/api/" + call, origin), { method: "POST",
    headers: { Authorization: "Bearer dev", "Content-Type": "application/json" }, body: JSON.stringify(args) });
  assert.ok(response.ok, await response.clone().text());
  return response.json();
};
const dir = mkdtempSync(join(tmpdir(), "resume-test-pinned-fonts-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const workspace = await api("workspace", {});
  const name = "Fictional pinned font specimen";
  const { drafts } = await api("draft_save", { name, folderId: workspace.folders[0].id,
    design: { ...workspace.templates[0].design, font: "Noto Sans" },
    children: [
      { id:"header", type:"header", text:"Pinned Heading", typography:{ font:"Space Grotesk", weight:700 } },
      { id:"body", type:"paragraph", text:"Fictional example body: north∕south", typography:{ weight:400 } },
      { id:"date", type:"paragraph", text:"Fictional italic date", typography:{ weight:400, italic:true } },
    ],
  });
  const draft = drafts.find(item => item.name === name);
  const page = await browser.newPage({ acceptDownloads:true });
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//u, route => route.abort());
  await page.goto(new URL("/?draft=" + draft.id, origin).href, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForFunction(() => {
    const loaded = [...document.fonts].filter(face => face.status === "loaded");
    return ["Noto Sans Resume", "Space Grotesk Resume"].every(family => loaded.some(face => face.family.includes(family)));
  });
  await exportTrigger(page).click();
  const pdf = exportDialog(page).getByRole("link", { name:"Download PDF",exact:true });
  await pdf.waitFor({timeout:90_000});
  const url = await pdf.getAttribute("href");
  const buffer = await page.evaluate(async (href) => [...new Uint8Array(await (await fetch(href)).arrayBuffer())], url);
  const file = join(dir,"fixture.pdf");
  writeFileSync(file, Buffer.from(buffer));
  const fonts = execFileSync("pdffonts", [file], { encoding:"utf8" });
  assert.match(fonts, /SpaceGrotesk.*Bold/u, fonts);
  assert.match(fonts, /NotoSans.*Regular/u, fonts);
  assert.match(fonts, /NotoSans.*Italic/u, fonts);
  assert.match(fonts, /SourceSerif4/u, "The division slash needs a real embedded fallback glyph.");
  const content = execFileSync("pdftotext", [file, "-"], { encoding:"utf8" });
  for (const line of ["Pinned Heading","Fictional example body: north∕south","Fictional italic date"]) assert.ok(content.includes(line), content);
  console.log("Pinned browser preview and PDF embed Noto Sans Regular/Italic and Space Grotesk Bold with Google blocked.");
} finally { await browser.close(); rmSync(dir,{recursive:true,force:true}); }
