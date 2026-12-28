import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { database } from "./local-db.ts";
import { operations } from "./service.ts";
import { localReviewRoute } from "./review-local-results.ts";
import { reviewTagsRoute } from "./review-tags.ts";
import { prepareReviewRevision } from "./review-source.ts";
import { reviewResume, QUALITY_DIMENSIONS } from "./review-engine.ts";
import { skillProposals } from "../packages/review/skill-proposals.ts";

const origin = "https://resume.test";
const quote = "Built accessible forms with TypeScript for a small team.";
const request = (path, body) => new Request(origin + path, {
  method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const call = (db, uid, body) => reviewTagsRoute(db, uid, body);
const count = async (db, table) => (await db.prepare(`SELECT count(*) n FROM ${table}`).first()).n;
const loc = ({ blockId, start, end }) => ({ blockId, start, end });
async function json200(response) {
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}
async function fixture(db, uid = "tag-owner") {
  const ops = operations(db, uid, origin, true, true);
  const { drafts: [draft] } = await ops("workspace", {});
  const saved = await ops("draft_save", { id: draft.id, revision: draft.revision, folderId: draft.folderId,
    name: "Fictional demo", design: draft.design, children: [
      { id: "one", type: "paragraph", text: "First demo bullet." },
      { id: "two", type: "paragraph", text: "Second demo bullet." },
      { id: "visible", type: "paragraph", text: quote },
    ] });
  const head = saved.drafts.find(d => d.id === draft.id), target = { id: head.id, revision: head.revision };
  const revision = await prepareReviewRevision(db, uid, target);
  const span = { blockId: "visible", start: 0, end: quote.length, quote };
  const result = await reviewResume({ revision }, { async evaluateQuality() {
    return { providerId: "local-byok:jev", modelId: "synthetic-fixture", quality: QUALITY_DIMENSIONS.map(d => ({ id: d.id, rating: 3, evidence: [span] })) };
  } });
  const savedResult = await localReviewRoute(request("/api/reviews/local/import", { target, result, confirm: true }), db, uid);
  assert.equal(savedResult.status, 200, await savedResult.clone().text());
  const review = { source: "local", id: (await savedResult.json()).record.id };
  const proposal = skillProposals(result).find(p => p.id === "skill-v1-accessibility");
  assert.ok(proposal, "fixture should create a deterministic accessibility proposal from the third bullet");
  return { ops, target, review, proposal, span: loc(proposal.span), quote: proposal.span.quote };
}
async function install(db) {
  for (const path of ["schema.sql", "oauth.sql", "../migrations/0002_review_ledger.sql", "../migrations/0003_review_usage.sql",
    "../migrations/0004_review_guest_trials.sql", "../migrations/0005_review_job_progress.sql", "../migrations/0006_local_review_results.sql", "../migrations/0007_review_feedback_events.sql", "../migrations/0008_review_tags.sql"]) {
    const statements = readFileSync(new URL(path, import.meta.url), "utf8").replace(/^--.*$/gm, "").trim().split(/\n(?=CREATE )/);
    await db.batch(statements.map(sql => db.prepare(sql)));
  }
}
const decision = (f, overrides = {}) => ({ action: "approve", target: f.target, review: f.review,
  proposalId: f.proposal.id, span: f.span, expectedEventId: null, requestId: crypto.randomUUID(), ...overrides });

test("local review tags validate exact third-bullet evidence, owner scope, replay and CAS without storing quotes", async () => {
  const db = database(), f = await fixture(db), before = await count(db, "review_credit_events");
  const body = decision(f);
  assert.equal((await call(db, "", body)).status, 404);
  assert.equal((await call(db, "foreign-owner", body)).status, 404);
  assert.equal((await call(db, "tag-owner", { ...body, span: { ...f.span, start: 1 } })).status, 400);
  assert.equal((await call(db, "tag-owner", { ...body, proposalId: "skill-v1-python" })).status, 400);
  const approved = await json200(await call(db, "tag-owner", body));
  assert.equal(approved.decisions[0].state, "approved");
  const replay = await json200(await call(db, "tag-owner", body));
  assert.equal(replay.replayed, true);
  assert.equal(replay.decisions[0].eventId, approved.decisions[0].eventId);
  assert.equal((await call(db, "tag-owner", decision(f, { requestId: crypto.randomUUID(), expectedEventId: null, action: "dismiss" }))).status, 409);
  const rows = (await db.prepare("SELECT * FROM review_tag_decisions").all()).results;
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes(f.quote), "tag sidecar stores provenance digests, never evidence quotes");
  assert.equal(await count(db, "review_credit_events"), before, "local tag operations do not consume hosted credits");
  const listed = await json200(await call(db, "tag-owner", { action: "list", target: f.target, review: f.review }));
  assert.equal(listed.decisions[0].state, "approved");
});

test("stale and locked writes reject, incomplete migration fails closed, draft cleanup removes private records", async () => {
  const db = database(), f = await fixture(db), body = decision(f);
  const locked = await f.ops("draft_lock", { ...f.target, mode: "resume" });
  const head = locked.drafts.find(d => d.id === f.target.id);
  assert.equal((await call(db, "tag-owner", body)).status, 409);
  const template = await f.ops("draft_lock", { id: head.id, revision: head.revision, mode: "template" });
  const templ = template.drafts.find(d => d.id === head.id);
  assert.equal((await call(db, "tag-owner", { ...body, target: { id: templ.id, revision: templ.revision } })).status, 404);
  await f.ops("draft_lock", { id: templ.id, revision: templ.revision, mode: "unlocked" });
  const latest = (await f.ops("workspace", {})).drafts.find(d => d.id === f.target.id);
  assert.equal((await call(db, "tag-owner", { ...body, target: { id: latest.id, revision: latest.revision + 1 } })).status, 404);
  assert.equal((await call(db, "tag-owner", { action: "targets", target: { id: latest.id, revision: latest.revision + 1 }, targets: [], expectedEventId: null, requestId: crypto.randomUUID() })).status, 409);
  db.exec("DROP TRIGGER delete_review_tags_with_draft");
  assert.deepEqual(await (await call(db, "tag-owner", { action: "list", target: f.target })).json(), { available: false });
  assert.equal((await call(db, "tag-owner", body)).status, 503);
  assert.equal(await count(db, "review_tag_decisions"), 0);
});

test("declared targets persist independently when the local result is deleted; draft deletion clears both", async () => {
  const db = database(), f = await fixture(db), resultId = f.review.id;
  const post = value => call(db, "tag-owner", value);
  const approved = await json200(await post(decision(f)));
  const targetsRequest = { action: "targets", target: f.target, targets: ["Accessibility", "TypeScript"], expectedEventId: null, requestId: crypto.randomUUID() };
  const savedTargets = await json200(await post(targetsRequest));
  assert.deepEqual(savedTargets.targets, ["Accessibility", "TypeScript"]);
  const deletion = await localReviewRoute(request("/api/reviews/local/delete", { target: f.target, id: resultId, confirm: true }), db, "tag-owner");
  assert.equal(deletion.status, 200, await deletion.clone().text());
  assert.equal(await count(db, "review_tag_decisions"), 0);
  const remaining = await json200(await post({ action: "list", target: f.target }));
  assert.deepEqual(remaining.targets, ["Accessibility", "TypeScript"]);
  assert.deepEqual(remaining.decisions, []);
  const head = (await f.ops("workspace", {})).drafts.find(d => d.id === f.target.id);
  await f.ops("remove", { collection: "drafts", id: head.id });
  assert.equal(await count(db, "review_tag_target_events"), 0);
  assert.equal(approved.decisions[0].state, "approved");
});

test("Miniflare D1 serializes duplicate tag requests and rejects competing expected-event writes", async () => {
  const mf = new Miniflare(await convertV4MiniflareOptions({ compatibilityDate: "2026-05-01", modules: true,
    script: 'export default {fetch(){return new Response("offline")}}', d1Databases: ["DB"] }));
  try {
    const db = await mf.getD1Database("DB"); await install(db);
    const f = await fixture(db, "d1-tag-owner"), body = decision(f);
    const responses = await Promise.all(Array.from({ length: 5 }, () => call(db, "d1-tag-owner", body)));
    const results = await Promise.all(responses.map(json200));
    assert.equal(new Set(results.map(r => r.decisions[0].eventId)).size, 1);
    assert.equal(await count(db, "review_tag_decisions"), 1);
    const competing = await Promise.all([
      call(db, "d1-tag-owner", decision(f, { action: "dismiss", expectedEventId: results[0].decisions[0].eventId })),
      call(db, "d1-tag-owner", decision(f, { action: "reset", expectedEventId: results[0].decisions[0].eventId })),
    ]);
    assert.deepEqual(competing.map(r => r.status).sort(), [200, 409]);
    assert.equal(await count(db, "review_tag_decisions"), 2);
  } finally { await mf.dispose(); }
});

test("target replacement scrubs obsolete text and stale replays cannot overwrite current intent",async()=>{
  const db=database(),f=await fixture(db);
  const write=body=>call(db,"tag-owner",body);
  const first={action:"targets",target:f.target,targets:["Senior"],requestId:crypto.randomUUID(),expectedEventId:null};
  const saved=await json200(await write(first));
  const clear={...first,targets:[],requestId:crypto.randomUUID(),expectedEventId:saved.targetEventId};
  const cleared=await json200(await write(clear));
  const replay=await json200(await write(first));
  assert.equal(replay.replayed,true);
  assert.deepEqual(replay.targets,[]);
  assert.equal(replay.targetEventId,cleared.targetEventId);
  assert.equal((await write({...first,targets:["Junior"]})).status,409);
  assert.equal((await write({...first,requestId:crypto.randomUUID()})).status,409);
  assert.equal((await write({...first,targets:["SQL","sql"]})).status,400);
  assert.equal((await db.prepare("SELECT count(*) n FROM review_tag_target_events WHERE targets_json<>'[]'").first()).n,0);
  db.exec("DELETE FROM workspaces WHERE uid='tag-owner'");
  assert.equal(await count(db,"review_tag_target_events"),0);
});
