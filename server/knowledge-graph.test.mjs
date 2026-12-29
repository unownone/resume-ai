import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./local-db.ts";
import { operations, projectPublic } from "./service.ts";
import {
  deleteKnowledgeIndexForUid,
  searchKnowledgeIndex,
  tokenizeKnowledgeQuery,
} from "./knowledge-index.ts";
import { guestWorkspace } from "../web/guest-workspace.ts";
import { contentFromFacts } from "../web/knowledge-content.ts";
import { projectVisibleNodes } from "./resume-contract.ts";

const design = { font: "Inter", size: 11, gap: 12, margin: 14, color: "#112233", align: "left", paper: "A4" };

test("tokenizeKnowledgeQuery strips punctuation, deduplicates, and returns empty for non-tokens", () => {
  assert.deepEqual(
    tokenizeKnowledgeQuery('Redis-cache (p99) "40%"! redis'),
    ["redis", "cache", "p99", "40"],
  );
  assert.deepEqual(tokenizeKnowledgeQuery("   !!!   "), []);
});

test("server knowledge commands persist enriched facts, edges, verification, merge, and knowledge_tokens index", async () => {
  const db = database();
  const alice = operations(db, "alice", "https://example.test", false, true);
  const bob = operations(db, "bob", "https://example.test", false, true);

  let ws = await alice("fact_save", {
    category: "Metrics",
    text: "Reduced API p99 latency by 40% using Redis caching",
    status: "verified",
    sourceKind: "manual",
    confidence: 95,
    tags: ["redis", "performance"],
    entities: ["Alder"],
  });
  const fact1 = ws.facts[0];
  assert.equal(fact1.status, "verified");
  assert.equal(fact1.confidence, 95);
  assert.deepEqual(fact1.tags, ["redis", "performance"]);

  ws = await alice("fact_save", {
    category: "Skill",
    text: "Redis distributed caching",
    status: "unverified",
    sourceKind: "auto_recreated",
    confidence: 60,
    tags: ["cache"],
  });
  const fact2 = ws.facts[1];

  ws = await alice("fact_save", {
    category: "Metrics",
    text: "Improved API latency with Redis",
    status: "unverified",
    sourceKind: "mcp",
  });
  const fact3 = ws.facts[2];

  ws = await alice("edge_save", { from: fact1.id, to: fact2.id, type: "uses", weight: 0.9, auto: false });
  ws = await alice("edge_save", { from: fact3.id, to: fact2.id, type: "uses", weight: 0.7, auto: true });
  assert.equal(ws.edges.length, 2);

  await assert.rejects(
    () => alice("edge_save", { from: fact1.id, to: fact1.id, type: "uses" }),
    /Self-loop/,
  );

  // Verify fact2
  ws = await alice("fact_verify", { id: fact2.id, status: "verified", confidence: 90, locked: true });
  assert.equal(ws.facts.find((f) => f.id === fact2.id).status, "verified");
  assert.equal(ws.facts.find((f) => f.id === fact2.id).locked, true);

  // Save draft referencing fact3 and verify public projection strips grounding
  const folderId = ws.folders[0].id;
  ws = await alice("draft_save", {
    name: "Fictional Backend Resume",
    folderId,
    design,
    children: [
      {
        id: "sec-exp",
        type: "section",
        text: "Experience",
        children: [
          {
            id: "b-latency",
            type: "bullet",
            text: "Cut API latency 40% via Redis",
            factId: fact3.id,
            grounding: [{ factId: fact3.id, factRevision: fact3.revision, strength: "strong", origin: "mcp" }],
          },
        ],
      },
    ],
  });
  const draft = ws.drafts[0];
  const pub = projectPublic(draft);
  assert.doesNotMatch(JSON.stringify(pub), /grounding|factId/);

  // Relational token-prefix search (AND semantics, higher score for tag/entity/exact hits) + cross-account isolation
  await bob("fact_save", { category: "Skill", text: "Bob private Redis secret" });
  const aliceHits = await searchKnowledgeIndex(db, "alice", "red (p99)!");
  assert.equal(aliceHits.length, 1);
  assert.equal(aliceHits[0].id, fact1.id);
  assert.ok(aliceHits[0].score > 0);
  const aliceTagHits = await searchKnowledgeIndex(db, "alice", "redis");
  assert.equal(aliceTagHits[0].id, fact1.id);
  assert.ok(aliceTagHits.every((h) => !h.text.includes("Bob")));
  const bobHits = await searchKnowledgeIndex(db, "bob", "latency");
  assert.equal(bobHits.length, 0);

  // Merge fact3 -> fact1 remaps draft grounding & deduplicates edges
  ws = await alice("fact_merge", { sourceId: fact3.id, targetId: fact1.id });
  assert.equal(ws.facts.length, 2);
  assert.equal(ws.edges.length, 1);
  const updatedBullet = ws.drafts[0].children[0].children[0];
  assert.equal(updatedBullet.factId, fact1.id);
  assert.equal(updatedBullet.grounding[0].factId, fact1.id);

  // Full lock prevents merging a referenced fact
  ws = await alice("draft_lock", { id: draft.id, revision: ws.drafts[0].revision, mode: "resume" });
  await assert.rejects(
    () => alice("fact_merge", { sourceId: fact1.id, targetId: fact2.id }),
    /locked/,
  );

  // Unlock, delete edge, remove fact1 -> preserves resume text while clearing unlocked ref
  ws = await alice("draft_lock", { id: draft.id, revision: ws.drafts[0].revision, mode: "unlocked" });
  const edgeId = ws.edges[0].id;
  ws = await alice("edge_delete", { id: edgeId });
  assert.equal(ws.edges.length, 0);
  ws = await alice("remove", { collection: "facts", id: fact1.id });
  assert.equal(ws.facts.length, 1);
  assert.equal(ws.drafts[0].children[0].children[0].text, "Cut API latency 40% via Redis");
  assert.equal(ws.drafts[0].children[0].children[0].factId, undefined);
  assert.equal(ws.drafts[0].children[0].children[0].grounding, undefined);

  // App-level cleanup deletes all indexed rows for alice without touching bob
  const cleaned = await deleteKnowledgeIndexForUid(db, "alice");
  assert.equal(cleaned.deleted, true);
  for (const table of ["knowledge_nodes", "knowledge_edges", "knowledge_groundings", "knowledge_tokens"]) {
    const remainingAlice = await db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE uid='alice'`).first();
    assert.equal(remainingAlice.c, 0);
  }
  const remainingBob = await db.prepare("SELECT COUNT(*) AS c FROM knowledge_nodes WHERE uid='bob'").first();
  assert.equal(remainingBob.c, 1);
});

test("guestWorkspace parity covers knowledge edges, verify, merge, cleanup, and copyFactContent grounding", async () => {
  const guest = guestWorkspace();
  let ws = await guest.call("fact_save", {
    category: "Skills",
    text: "TypeScript",
    status: "unverified",
    sourceKind: "manual",
    tags: ["ts"],
  });
  const f1 = ws.facts[0];
  ws = await guest.call("fact_save", {
    category: "Skills",
    text: "TypeScript strict mode",
    status: "verified",
  });
  const f2 = ws.facts[1];
  ws = await guest.call("edge_save", { from: f1.id, to: f2.id, type: "related", weight: 0.8 });
  assert.equal(ws.edges.length, 1);

  ws = await guest.call("fact_verify", { id: f1.id, status: "verified", confidence: 92 });
  assert.equal(ws.facts.find((f) => f.id === f1.id).status, "verified");

  const reused = contentFromFacts([f1]);
  const skillNode = reused.children.find((n) => n.text === "Skills").children[0];
  assert.equal(skillNode.factId, f1.id);
  assert.equal(skillNode.grounding[0].factId, f1.id);
  assert.equal(skillNode.grounding[0].factRevision, f1.revision);
  assert.doesNotMatch(JSON.stringify(projectVisibleNodes(reused.children)), /grounding|factId/);

  ws = await guest.call("draft_save", {
    name: "Guest Draft",
    folderId: ws.folders[0].id,
    design,
    children: reused.children,
  });
  ws = await guest.call("fact_merge", { sourceId: f1.id, targetId: f2.id });
  assert.equal(ws.facts.length, 1);
  assert.equal(ws.edges.length, 0);
  assert.equal(ws.drafts[0].children.find((n) => n.text === "Skills").children[0].factId, f2.id);

  ws = await guest.call("remove", { collection: "facts", id: f2.id });
  assert.equal(ws.facts.length, 0);
  assert.equal(ws.drafts[0].children.find((n) => n.text === "Skills").children[0].text, "TypeScript");
  assert.equal(ws.drafts[0].children.find((n) => n.text === "Skills").children[0].grounding, undefined);
});

test("unified UI/MCP/guest operations cover knowledge_graph, search filters, match, resume_extract_facts, and autoGround", async () => {
  const db = database();
  const alice = operations(db, "alice", "https://example.test", false, true);
  const bob = operations(db, "bob", "https://example.test", false, true);

  let ws = await alice("draft_save", {
    name: "Sam Fictional",
    folderId: (await alice("workspace", {})).folders[0].id,
    design,
    children: [
      {
        id: "sec-exp",
        type: "section",
        text: "Experience",
        children: [
          { id: "r1", type: "role", text: "Senior product designer, Alder | 2022 – Present" },
          { id: "b1", type: "bullet", text: "Cut patient registration time from 9 minutes to 6 across 4 clinics." },
          { id: "b2", type: "bullet", text: "Hidden private compensation note", hidden: true },
        ],
      },
    ],
  });
  const draft = ws.drafts[0];

  // Extract facts from draft
  const extracted = await alice("resume_extract_facts", { id: draft.id, revision: draft.revision });
  assert.equal(extracted.createdCount, 2);
  assert.ok(extracted.workspace.facts.every((f) => !f.text.includes("compensation")));
  assert.ok(extracted.workspace.edges.some((e) => e.type === "part_of"));

  // knowledge_graph returns facts, edges, backlinksByFact, summary
  const graph = await alice("knowledge_graph", {});
  assert.equal(graph.facts.length, 2);
  assert.equal(graph.summary.totalFacts, 2);
  assert.equal(graph.summary.groundedClaims, 2);
  const metricFact = graph.facts.find((f) => f.category === "Metrics");
  assert.ok(metricFact);
  assert.equal(graph.backlinksByFact[metricFact.id].length, 1);

  // knowledge_search supports query + entity filter + cross-account isolation
  await bob("fact_save", { category: "Metrics", text: "Bob private clinics metric" });
  const hits = await alice("knowledge_search", { query: "registration", entity: "Alder" });
  assert.equal(hits.total, 1);
  assert.equal(hits.results[0].id, metricFact.id);
  assert.equal(hits.results[0].backlinkCount, 1);
  const bobHits = await bob("knowledge_search", { query: "registration" });
  assert.equal(bobHits.total, 0);

  // knowledge_match scores existing facts before writes
  const match = await alice("knowledge_match", {
    text: "Reduced patient registration from 9 minutes to 6",
    sectionTitle: "Experience",
  });
  assert.equal(match.suggestedCategory, "Metrics");
  assert.equal(match.matches[0].factId, metricFact.id);

  // autoGround creates unverified candidate node for unmatched claim
  const saved = await alice("draft_save", {
    id: draft.id,
    revision: extracted.workspace.drafts[0].revision,
    name: draft.name,
    folderId: draft.folderId,
    design,
    autoGround: true,
    children: [
      {
        id: "sec-exp",
        type: "section",
        text: "Experience",
        children: [
          ...extracted.workspace.drafts[0].children[0].children,
          { id: "b-new", type: "bullet", text: "Shipped quarterly accessibility review checklist" },
        ],
      },
    ],
  });
  assert.equal(saved.facts.length, 3);
  const autoFact = saved.facts.find((f) => f.sourceKind === "auto_recreated");
  assert.ok(autoFact);
  assert.equal(autoFact.status, "unverified");

  // Full lock blocks resume_extract_facts
  const locked = await alice("draft_lock", { id: draft.id, revision: saved.drafts[0].revision, mode: "resume" });
  await assert.rejects(
    () => alice("resume_extract_facts", { id: draft.id, revision: locked.drafts[0].revision }),
    /locked/i,
  );

  // Guest parity
  const guest = guestWorkspace();
  const gws = await guest.call("draft_save", {
    name: "Guest Resume",
    folderId: guest.read().folders[0].id,
    design,
    autoGround: true,
    children: [{ id: "g1", type: "bullet", text: "Built accessible design system tokens" }],
  });
  assert.equal(gws.facts.length, 1);
  const gGraph = await guest.call("knowledge_graph", {});
  assert.equal(gGraph.summary.totalFacts, 1);
  const gSearch = await guest.call("knowledge_search", { query: "tokens" });
  assert.equal(gSearch.total, 1);
  const gMatch = await guest.call("knowledge_match", { text: "Built accessible design system tokens" });
  assert.equal(gMatch.matches[0].confidence, 100);
});
