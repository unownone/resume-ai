import assert from "node:assert/strict";
import { chromium } from "playwright-core";

function fixture() {
  const stream = [
    "BT /F1 12 Tf 40 760 Td (Local PDF evidence) Tj ET",
    "BT /F1 12 Tf 230 705 Td (Body) Tj /F2 12 Tf 30 0 Td (Styled) Tj ET",
    "BT /F1 12 Tf 24 703 Td (Sidebar) Tj ET",
    "BT /F2 24.5 Tf 24 660 Td (Heading) Tj ET",
    "0.6 0.1 0.2 RG 0.5 w 205 690 m 205 738 l S",
  ].join("\n");
  const body = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 7 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream",
    "<< /Type /Annot /Subtype /Link /Rect [39 757 180 775] /A << /S /URI /URI (https://example.com/fixture) >> >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [i,value] of body.entries()) { offsets.push(pdf.length); pdf += (i+1)+" 0 obj\n"+value+"\nendobj\n"; }
  const xref = pdf.length;
  pdf += "xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(offset=>String(offset).padStart(10,"0")+" 00000 n \n").join("");
  pdf += "trailer\n<< /Root 1 0 R /Size "+offsets.length+" >>\nstartxref\n"+xref+"\n%%EOF\n";
  return pdf;
}


const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
async function api(key, body) {
  const response = await fetch(new URL("/api/" + key, origin), { method: "POST",
    headers: { Authorization: "Bearer dev", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json();
  assert(response.ok, JSON.stringify(data));
  return data;
}
const name = "Fictional PDF import browser test";
const text = "Local PDF evidence";
const href = "https://example.com/fixture";
const baseline = await api("workspace", {});
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  const staging = [];
  const saves = [];
  const stageResponse = page.waitForResponse(response => response.url() === new URL("/api/import_stage", origin).href);
  page.on("request", request => {
    if (request.url() === new URL("/api/import_stage", origin).href) staging.push(request.postDataJSON());
    if (request.url() === new URL("/api/draft_save", origin).href) saves.push(request.postDataJSON());
  });
  await page.goto(new URL("/resumes", origin).href);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import resume" });
  const upload = dialog.getByLabel("Extracted resume evidence or PDF");
  const select = (buffer, filename="fictional.pdf") => upload.setInputFiles({ name:filename, mimeType:"application/pdf", buffer });
  await select(Buffer.from("this is not a PDF"));
  await dialog.getByRole("alert").filter({ hasText: "valid PDF header" }).waitFor();
  assert.deepEqual(staging, []);
  await select(Buffer.from(fixture(), "ascii"));
  await dialog.getByRole("status").filter({ hasText: "· Review" }).waitFor();
  const linked = dialog.getByRole("link", { name: text, exact: true }).first();
  await linked.waitFor();
  assert.equal(await linked.getAttribute("href"), href);
  await dialog.getByText("Original PDF page geometry and warnings", { exact: true }).click();
  await dialog.getByText("Page 1: 595 × 842 pt", { exact: true }).waitFor();
  await dialog.getByText(/^pdf-row-1: 40, 70, .*82 pt$/u).waitFor();
  await dialog.getByText("Page 1: multi column reading order requires review", { exact: true }).waitFor();
  await dialog.getByText("Page 1: original font unverified", { exact: true }).waitFor();
  assert.equal(staging.length, 1);
  assert.deepEqual(Object.keys(staging[0]).sort(), ["format", "rows"]);
  assert.equal(staging[0].format, "pdf");
  const candidate = await (await stageResponse).json();
  // Test the local capability without composing it into the review UI or the API payload.
  const proposal = await page.evaluate(async ({ bytes, provenance }) => {
    const { extractBrowserPdfEvidence } = await import("/web/pdf-import.ts");
    const { proposePdfGeometry } = await import("/web/pdf-import-evidence.ts");
    const file = new File([bytes], "fictional.pdf", {type:"application/pdf"});
    return proposePdfGeometry(await extractBrowserPdfEvidence(file), provenance);
  }, {bytes:fixture(), provenance:candidate.provenance});
  assert.equal(proposal.paper, "A4");
  assert.deepEqual(proposal.typography.map(row=>[row.blockId,row.sizePt]),[
    ["import-row-1",12],["import-row-2",12],["import-row-3",12],["import-row-4",24.5],
  ]);
  assert(candidate.children.every(row=>row.typography === undefined));
  assert.equal(staging[0].rows[0].runs[0].text, text);
  assert.deepEqual(staging[0].rows.map(row => row.runs.map(run => run.text).join("").replace(/\s+/g," ").trim()), [text, "Body Styled", "Sidebar", "Heading"]);
  assert(staging[0].rows.every(row => row.observedFont === undefined));
  assert.equal(staging[0].rows[0].runs[0].link.href, href);
  assert.equal((await api("workspace", {})).drafts.length, baseline.drafts.length);
  await dialog.getByLabel("Draft name").fill(name);
  const measured = dialog.getByRole("checkbox", {name:"Use measured PDF text sizes"});
  const reviewed = dialog.getByRole("checkbox", {name:/reviewed the candidate/i});
  const heading = dialog.locator('.preview-frame [data-block-id="import-row-4"]').first();
  const size = () => heading.evaluate(node=>parseFloat(getComputedStyle(node).fontSize));
  assert.equal(await measured.isChecked(), false);
  const previousSize = await size();
  await reviewed.check();
  await measured.check();
  assert.equal(await reviewed.isChecked(), false);
  assert(Math.abs(await size()-24.5*96/72)<.1);
  await measured.uncheck();
  assert.equal(await size(),previousSize);

  // A changed JSON source loses all local PDF size proposals, even if row IDs are unchanged.
  await dialog.getByText("Correct or omit extracted evidence",{exact:true}).click();
  const json=dialog.getByLabel("Evidence JSON");
  const previousSource=await json.inputValue();
  await json.fill(previousSource+" ");
  await dialog.getByRole("button", {name:"Review corrected evidence"}).click();
  await dialog.getByRole("status").filter({hasText:"· Review"}).waitFor();
  await dialog.getByRole("button", {name:"Create private draft",exact:true}).waitFor();
  assert.equal(await measured.count(),0);
  await select(Buffer.from(fixture(),"ascii"),"fictional-again.pdf");
  await measured.waitFor();
  assert.equal(await measured.isChecked(),false);
  await measured.check();
  await reviewed.check();
  await dialog.getByRole("button", { name: "Create private draft", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Private draft created and verified" }).waitFor();
  assert.equal(saves.length,1);
  assert.deepEqual(Object.keys(saves[0]).sort(),["children","design","folderId","name"]);
  assert.deepEqual(saves[0].children.find(row=>row.id==="import-row-4").typography,{size:24.5});
  assert(staging.every(payload=>Object.keys(payload).sort().join(",")==="format,rows"));
  const workspace = await api("workspace", {});
  assert.equal(workspace.drafts.length, baseline.drafts.length + 1);
  const saved = workspace.drafts.find(draft => draft.name === name);
  assert(saved?.id && Number.isInteger(saved.revision), "A specific private revision was saved");
  assert.equal(saved.publishedRevision ?? null, null);
  assert.equal(saved.slug ?? null, null);
  const verify = async () => {
    const { draft } = await api("resume_preview", { id: saved.id, revision: saved.revision });
    assert.equal(draft.revision, saved.revision);
    assert.equal(draft.children[0].text, text);
    assert.equal(draft.children[0].richText[0].href, href);
    assert.deepEqual(draft.children.find(row=>row.id==="import-row-4").typography,{size:24.5});
    return draft.children;
  };
  const children = await verify();
  await page.goto(new URL("/resumes/" + encodeURIComponent(saved.id), origin).href);
  const after = page.getByRole("link", { name: text, exact: true }).first();
  await after.waitFor();
  assert.equal(await after.getAttribute("href"), href);
  assert.deepEqual(await verify(), children);
  console.log("PDF fixture: local extraction, geometry review, no file upload, private save and exact-revision browser reload verified.");
} finally { await browser.close(); }
