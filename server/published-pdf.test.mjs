import assert from "node:assert/strict";
import test from "node:test";
import { database } from "./local-db.ts";
import { handle } from "./worker.ts";
import { operations } from "./service.ts";
import { maxPublishedPdfBytes, publishedPdfBytes } from "./published-pdf.ts";
import { publicationPdf } from "../test/fixtures/publication-pdf.mjs";

const origin = "https://pdf-test.example";
const bytesA = publicationPdf("Fictional resume A");
const bytesB = publicationPdf("Fictional resume B");
const base64 = btoa(bytesA);

function harness() {
  const DB = database();
  const entries = new Map();
  const queued = [];
  const cache = {
    matches: 0,
    hits: 0,
    puts: 0,
    async match(req) {
      this.matches++;
      const entry = entries.get(req.url);
      if (entry) this.hits++;
      return entry?.clone();
    },
    async put(req, res) {
      this.puts++;
      assert.match(res.headers.get("cache-control"), /public/);
      entries.set(req.url, res.clone());
    },
  };
  const edge = { cache, waitUntil: p => queued.push(p) };
  return {
    DB, cache, entries,
    settle: () => Promise.all(queued.splice(0)),
    get: path => handle(new Request(new URL(path, origin)), { DB }, true, edge),
    post: (key, data, auth = true) => handle(new Request(origin + "/api/" + key, {
      method: "POST",
      headers: auth ? { Authorization: "Bearer dev" } : {},
      body: JSON.stringify(data),
    }), { DB }, true, edge),
    count: async () => (await DB.prepare("SELECT count(*) AS n FROM published_pdf_artifacts").first()).n,
  };
}

test("only publication stores exact bytes, cached by revision and inaccessible after unpublish", async () => {
  const h = harness();
  const saved = (await (await h.post("workspace", {})).json()).drafts[0];
  const { id, revision, name, folderId, children, design } = saved;
  assert.equal(await h.count(), 0);
  const anchor = { id, revision, slug: "fictional" };
  assert.equal((await h.post("publish", { ...anchor, pdfBase64: base64 }, false)).status, 401);
  assert.equal((await h.post("publish", anchor)).status, 400);
  assert.equal((await h.post("publish", { ...anchor, pdfBase64: btoa("not a PDF") })).status, 400);
  assert.equal(await h.count(), 0);
  assert.equal((await h.post("publish", { ...anchor, revision: revision + 1, pdfBase64: base64 })).status, 400);
  assert.equal(await h.count(), 0);
  assert.equal((await h.get("/api/public/fictional/pdf")).status, 404);

  assert.equal((await h.post("publish", { ...anchor, pdfBase64: base64 })).status, 200);
  await h.settle();
  assert.equal(await h.count(), 1);
  assert.equal(h.cache.puts, 1);
  const pub = await (await h.get("/api/public/fictional")).json();
  assert.equal(pub.revision, revision);
  assert.equal(pub.publishedPdfId, undefined);
  assert.equal(pub.pdfUrl, "/api/public/fictional/pdf?revision=" + revision);
  const cachedPath = [...h.entries.keys()][0];
  assert.equal((await h.get(cachedPath)).status, 404);
  const pdf = await h.get(pub.pdfUrl);
  assert.equal(await pdf.text(), bytesA);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(pdf.headers.get("cache-control"), "private, no-store");
  assert.equal(pdf.headers.get("x-resume-pdf-cache"), "HIT");
  assert.equal(h.cache.hits, 1);

  const draft = structuredClone(children);
  draft[0].text = "Private current draft";
  assert.equal((await h.post("draft_save", { id, revision, name, folderId, design, children: draft })).status, 200);
  assert.equal(await h.count(), 1);
  assert.equal(await (await h.get(pub.pdfUrl)).text(), bytesA);
  const latest = await (await h.post("published_snapshot", { id })).json();
  assert.equal(latest.revision, revision);
  assert.notEqual(latest.children[0].text, draft[0].text);

  const head = { ...anchor, revision: revision + 1 };
  assert.equal((await h.post("publish", { ...head, pdfBase64: btoa(bytesB) })).status, 200);
  await h.settle();
  const live = await (await h.get("/api/public/fictional")).json();
  assert.equal(live.pdfUrl, "/api/public/fictional/pdf?revision=" + head.revision);
  assert.equal((await h.get(pub.pdfUrl)).status, 404);
  assert.equal(await (await h.get(live.pdfUrl)).text(), bytesB);
  assert.equal(await h.count(), 1);

  assert.equal((await h.post("publish", { ...head, slug: null })).status, 200);
  assert.equal(await h.count(), 0);
  assert.equal(h.entries.size, 2, "Edge cache is still warm; access control must win before lookup");
  const hits = h.cache.hits;
  assert.equal((await h.get(live.pdfUrl)).status, 404);
  assert.equal((await h.get("/api/public/fictional")).status, 404);
  assert.equal(h.cache.hits, hits);
  assert.equal(await (await h.post("published_snapshot", { id })).json(), null);
});

test("legacy published snapshots and cross-owner collisions cannot leak or orphan PDF bytes", async () => {
  const h = harness();
  const demo = (await (await h.post("workspace", {})).json()).drafts[0];
  const other = operations(h.DB, "other", origin, true);
  const ownWorkspace = await other("workspace", {});
  const own = (await other("draft_save", {
    name: "Another fictional resume",
    folderId: ownWorkspace.folders[0].id,
    design: demo.design,
    children: demo.children,
  })).drafts.at(-1);
  const row = await h.DB.prepare("SELECT data FROM workspaces WHERE uid='other'").first();
  const legacy = JSON.parse(row.data);
  legacy.drafts.at(-1).slug = "legacy";
  legacy.drafts.at(-1).publishedRevision = own.revision;
  await h.DB.prepare("UPDATE workspaces SET data=? WHERE uid='other'").bind(JSON.stringify(legacy)).run();
  assert.equal((await h.get("/api/public/legacy")).status, 200);
  assert.equal((await (await h.get("/api/public/legacy")).json()).pdfUrl, undefined);
  assert.equal((await h.get("/api/public/legacy/pdf")).status, 404);

  const result = await h.post("publish", { id: demo.id, revision: demo.revision, slug: "legacy", pdfBase64: base64 });
  assert.equal(result.status, 400);
  assert.match((await result.json()).error, /Path already taken/);
  assert.equal(await h.count(), 0);
  assert.equal((await h.get("/api/public/legacy/pdf")).status, 404);
  assert.equal((await h.post("published_snapshot", { id: own.id })).status, 400);
});

test("oversized PDF payloads are rejected before storage", () => {
  assert.throws(() => publishedPdfBytes(btoa("%PDF-1.4\n" + "a".repeat(maxPublishedPdfBytes) + "\n%%EOF")), /under 1.5 MB/);
});

test("failed origin storage cannot replace the last published revision", async () => {
  const h = harness();
  const { id, revision, name, folderId, design, children } = (await (await h.post("workspace", {})).json()).drafts[0];
  assert.equal((await h.post("publish", { id, revision, slug: "last-good", pdfBase64: base64 })).status, 200);
  await h.settle();
  await h.post("draft_save", { id, revision, name, folderId, design, children });
  h.DB.exec("CREATE TRIGGER synthetic_storage_failure BEFORE INSERT ON published_pdf_artifacts BEGIN SELECT RAISE(ABORT, 'Injected storage error'); END");
  assert.equal((await h.post("publish", { id, revision: revision + 1, slug: "last-good", pdfBase64: btoa(bytesB) })).status, 400);
  assert.equal(await h.count(), 1);
  const old = await (await h.get("/api/public/last-good")).json();
  assert.equal(old.revision, revision);
  assert.equal(await (await h.get(old.pdfUrl)).text(), bytesA);
});

test("exact public HTML/metadata/PDF pins cannot resolve a different revision or a reused slug", async () => {
  const h = harness();
  const saved = (await (await h.post("workspace", {})).json()).drafts[0];
  const { id, revision, name, folderId, children, design } = saved;
  const slug = "revision-pinned";
  const api = "/api/public/" + slug;
  const pin = "?revision=" + revision + "&draft=" + id;
  assert.equal((await h.post("publish", { id, revision, slug, pdfBase64: base64 })).status, 200);
  assert.equal((await h.get(api + pin)).status, 200);
  assert.equal(await (await h.get(api + "/pdf" + pin)).text(), bytesA);
  assert.equal((await h.get(api + "?revision=1&revision=1")).status, 404);
  for (const suffix of ["?revision=0", "?revision=1&draft=another", "?revision=1&draft="]) {
    assert.equal((await h.get(api + suffix)).status, 404);
    assert.equal((await h.get(api + "/pdf" + suffix)).status, 404);
  }
  const head = await handle(new Request(new URL(api + pin, origin), { method: "HEAD" }), { DB: h.DB }, true);
  assert.equal(head.status, 200);
  assert.match(head.headers.get("content-type"), /application\/json/u);
  assert.equal(await head.text(), "");
  const pdfHead = await handle(new Request(new URL(api + "/pdf" + pin, origin), { method: "HEAD" }), { DB: h.DB }, true);
  assert.equal(pdfHead.status, 200);
  assert.equal(pdfHead.headers.get("content-type"), "application/pdf");

  // The old exact link remains valid through private edits until republishing.
  assert.equal((await h.post("draft_save", { id, revision, name, folderId, children, design })).status, 200);
  assert.equal((await h.get(api + pin)).status, 200);
  assert.equal((await h.post("publish", { id, revision: revision + 1, slug, pdfBase64: btoa(bytesB) })).status, 200);
  assert.equal((await h.get(api + pin)).status, 404);
  assert.equal((await h.get(api + "/pdf" + pin)).status, 404);
  assert.equal((await h.get(api)).status, 200, "ordinary links always resolve current live publication");
  assert.equal((await h.post("publish", { id, revision: revision + 1, slug: null })).status, 200);
  assert.equal((await h.get(api + pin)).status, 404);
  // A different draft with an equal revision may later use the same slug.
  const newWorkspace = await (await h.post("draft_save", { name: "Different resume", folderId, children, design })).json();
  const replacement = newWorkspace.drafts.at(-1);
  assert.notEqual(replacement.id, id);
  assert.equal(replacement.revision, revision);
  assert.equal((await h.post("publish", { id: replacement.id, revision, slug, pdfBase64: btoa(bytesB) })).status, 200);
  assert.equal((await h.get(api + pin)).status, 404);
  assert.equal((await h.get(api + "/pdf" + pin)).status, 404);
  assert.equal((await h.get(api + "?revision=" + revision)).status, 200, "legacy revision-only pins remain compatible");
  assert.equal((await h.get(api + "/pdf?revision=" + revision)).status, 200);
  assert.equal(await (await h.get(api + "/pdf?revision=" + revision + "&draft=" + replacement.id)).text(), bytesB);
});
