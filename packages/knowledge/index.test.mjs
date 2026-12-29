import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalEdgeId,
  factBacklinks,
  graphSummary,
  mergeFactsInWorkspace,
  normalizeNodeGrounding,
  removeFactReferences,
  validateKnowledgeGraph,
} from "./index.ts";
import { createDraft, projectVisibleNode } from "../domain/index.ts";
import { projectVisibleNodes } from "../../server/resume-contract.ts";

test("normalizeNodeGrounding lifts legacy factId and deduplicates multi-fact links", () => {
  const links = normalizeNodeGrounding({
    factId: "f-legacy",
    grounding: [
      { factId: "f-a", factRevision: 1, strength: "loose", confidence: 60, origin: "auto" },
      { factId: "f-a", factRevision: 2, strength: "strong", confidence: 88, origin: "manual" },
      { factId: "f-b", strength: "loose", origin: "mcp" },
    ],
  });
  assert.equal(links.length, 3);
  const fa = links.find((l) => l.factId === "f-a");
  assert.equal(fa.strength, "strong");
  assert.equal(fa.factRevision, 2);
  assert.equal(fa.confidence, 88);
  assert.equal(links.find((l) => l.factId === "f-legacy")?.strength, "strong");

  const derivedId = canonicalEdgeId({ from: "a", to: "b", type: "supports" });
  assert.match(derivedId, /^[\w-]{1,100}$/);
  assert.equal(derivedId, canonicalEdgeId({ from: "a", to: "b", type: "supports" }));
  assert.notEqual(derivedId, canonicalEdgeId({ from: "b", to: "a", type: "supports" }));
  assert.equal(canonicalEdgeId({ id: "edge-1", from: "a", to: "b", type: "supports" }), "edge-1");
});

test("validateKnowledgeGraph validates enriched metadata and rejects self-loops or bad bounds", () => {
  const valid = validateKnowledgeGraph(
    [
      { id: "f1", category: "Metrics", text: "Cut latency 40%", revision: 1, status: "verified", sourceKind: "manual", confidence: 95, tags: ["redis"], entities: ["Alder"] },
      { id: "f2", category: "Skill", text: "Redis caching", revision: 1, status: "unverified", sourceKind: "auto_recreated", confidence: 55 },
    ],
    [{ from: "f1", to: "f2", type: "uses", weight: 0.9, auto: true }],
  );
  assert.equal(valid.facts.length, 2);
  assert.throws(
    () => validateKnowledgeGraph([{ id: "f1", category: "Skill", text: "TS", revision: 1 }], [{ from: "f1", to: "f1", type: "uses" }]),
    /Self-loop/,
  );
  assert.throws(
    () => validateKnowledgeGraph([{ id: "f1", category: "Skill", text: "TS", revision: 1, confidence: 120 }]),
    /0 and 100/,
  );
  assert.throws(
    () => validateKnowledgeGraph(
      [{ id: "f1", category: "Skill", text: "TS", revision: 1 }, { id: "f2", category: "Skill", text: "JS", revision: 1 }],
      [{ from: "f1", to: "f2", type: "similar", weight: 1.5 }],
    ),
    /0 and 1/,
  );
  assert.throws(
    () => validateKnowledgeGraph([{ id: "f1", category: "Skill", text: "TS", revision: 1 }], [{ from: "f1", to: "missing", type: "uses" }]),
    /Unknown/,
  );
  assert.throws(
    () => validateKnowledgeGraph([
      { id: "dup", category: "Skill", text: "TS", revision: 1 },
      { id: "dup", category: "Skill", text: "JS", revision: 1 },
    ]),
    /Duplicate/,
  );
});

test("factBacklinks detects multi-fact bullets and stale revisions", () => {
  const draft = createDraft({
    id: "d1",
    name: "Backend resume",
    folderId: "f",
    design: { font: "Inter" },
    children: [
      {
        id: "sec",
        type: "section",
        text: "Experience",
        children: [
          {
            id: "b1",
            type: "bullet",
            text: "Cut p99 latency by 40% with Redis",
            factId: "f1",
            grounding: [
              { factId: "f1", factRevision: 1, strength: "strong" },
              { factId: "f2", factRevision: 2, strength: "loose" },
            ],
          },
          { id: "b2", type: "bullet", text: "Ungrounded fictional note" },
        ],
      },
    ],
  });
  const backlinks1 = factBacklinks([draft], "f1", 2);
  assert.equal(backlinks1.length, 1);
  assert.equal(backlinks1[0].stale, true);
  assert.equal(backlinks1[0].linkedRevision, 1);
  const backlinks2 = factBacklinks([draft], "f2", 2);
  assert.equal(backlinks2[0].stale, false);
  assert.equal(backlinks2[0].strength, "loose");
});

test("mergeFactsInWorkspace merges tags/entities, remaps edges with safe IDs, drops self-loops, and updates draft grounding", () => {
  const facts = [
    { id: "src", category: "Metrics", text: "Reduced API latency", revision: 1, tags: ["Redis", "perf"], entities: ["Alder"] },
    { id: "tgt", category: "Metrics", text: "Cut p99 latency 40%", revision: 2, tags: ["redis", "latency"], entities: ["Alder", "API"] },
    { id: "other", category: "Skill", text: "Redis", revision: 1 },
  ];
  const edges = [
    { from: "src", to: "tgt", type: "similarity" },
    { from: "src", to: "other", type: "uses" },
    { from: "tgt", to: "other", type: "uses" },
  ];
  const draft = createDraft({
    id: "d1",
    name: "Base",
    folderId: "f",
    design: { font: "Inter" },
    children: [
      {
        id: "b1",
        type: "bullet",
        text: "Cut p99 latency 40% via Redis",
        factId: "src",
        grounding: [
          { factId: "src", factRevision: 1, strength: "strong" },
          { factId: "tgt", factRevision: 2, strength: "loose" },
        ],
      },
    ],
  });
  const merged = mergeFactsInWorkspace(facts, edges, [draft], "src", "tgt");
  assert.equal(merged.facts.length, 2);
  const target = merged.facts.find((f) => f.id === "tgt");
  assert.equal(target.revision, 3);
  assert.deepEqual(target.tags, ["redis", "latency", "perf"]);
  assert.deepEqual(target.entities, ["Alder", "API"]);
  assert.equal(merged.edges.length, 1);
  assert.equal(merged.edges[0].from, "tgt");
  assert.equal(merged.edges[0].to, "other");
  assert.match(merged.edges[0].id, /^[\w-]{1,100}$/);
  const bullet = merged.drafts[0].children[0];
  assert.equal(bullet.factId, "tgt");
  assert.equal(bullet.grounding.length, 1);
  assert.equal(bullet.grounding[0].factId, "tgt");
  assert.equal(bullet.grounding[0].strength, "strong");
  assert.equal(bullet.grounding[0].factRevision, 3);
});

test("removeFactReferences strips edges and dangling links while preserving text", () => {
  const draft = createDraft({
    id: "d1",
    name: "Base",
    folderId: "f",
    design: { font: "Inter" },
    children: [
      {
        id: "b1",
        type: "bullet",
        text: "Kept fictional bullet text",
        factId: "gone",
        grounding: [
          { factId: "gone", strength: "strong" },
          { factId: "stay", strength: "loose" },
        ],
      },
    ],
  });
  const edges = [
    { from: "gone", to: "stay", type: "uses" },
    { from: "stay", to: "other", type: "related" },
  ];
  const cleaned = removeFactReferences(edges, [draft], "gone");
  assert.equal(cleaned.edges.length, 1);
  assert.equal(cleaned.edges[0].from, "stay");
  const bullet = cleaned.drafts[0].children[0];
  assert.equal(bullet.text, "Kept fictional bullet text");
  assert.equal(bullet.factId, undefined);
  assert.deepEqual(bullet.grounding, [{ factId: "stay", strength: "loose" }]);
});

test("graphSummary and visible projections keep provenance private", () => {
  const node = {
    id: "b1",
    type: "bullet",
    text: "Shipped design tokens",
    factId: "f1",
    grounding: [{ factId: "f1", strength: "strong", origin: "manual" }],
    provenance: "private",
  };
  const domainVisible = projectVisibleNode(node);
  assert.equal(Object.hasOwn(domainVisible, "factId"), false);
  assert.equal(Object.hasOwn(domainVisible, "grounding"), false);
  assert.equal(Object.hasOwn(domainVisible, "provenance"), false);
  const serverVisible = projectVisibleNodes([node])[0];
  assert.equal(Object.hasOwn(serverVisible, "factId"), false);
  assert.equal(Object.hasOwn(serverVisible, "grounding"), false);

  const summary = graphSummary(
    [
      { id: "f1", category: "Skill", text: "Tokens", revision: 1, status: "verified" },
      { id: "f2", category: "Metrics", text: "2x faster", revision: 1, status: "unverified" },
    ],
    [{ from: "f1", to: "f2", type: "uses" }],
    [
      createDraft({
        id: "d1",
        name: "General",
        folderId: "f",
        design: { font: "Inter" },
        children: [node, { id: "b2", type: "bullet", text: "Unlinked line" }],
      }),
    ],
  );
  assert.equal(summary.totalFacts, 2);
  assert.equal(summary.verifiedFacts, 1);
  assert.equal(summary.unverifiedFacts, 1);
  assert.equal(summary.edgeCount, 1);
  assert.equal(summary.groundedClaims, 1);
  assert.equal(summary.ungroundedClaims, 1);
});
