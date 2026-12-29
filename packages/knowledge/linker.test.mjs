import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyClaimCategory,
  extractClaimMetadata,
  extractFactsFromDraft,
  generateHeuristicEdges,
  groundClaimOrRecreate,
  groundDraftClaims,
  matchClaimToFacts,
} from "./index.ts";
import { createDraft } from "../domain/index.ts";

test("classifyClaimCategory infers canonical categories from structure and text", () => {
  assert.equal(classifyClaimCategory("Sam Rivera", { nodeType: "header" }), "Identity");
  assert.equal(classifyClaimCategory("Senior product designer, Alder | 2022 – Present", { nodeType: "role" }), "Roles");
  assert.equal(classifyClaimCategory("Reduced API latency by 40% using Redis"), "Metrics");
  assert.equal(classifyClaimCategory("BA, Interaction Design", { sectionTitle: "Education" }), "Education");
  assert.equal(classifyClaimCategory("TypeScript, React, SQLite, CSS, Figma"), "Skills");
  assert.equal(classifyClaimCategory("Partnered with nurses and engineers on shared tablets"), "Stories");
  assert.equal(classifyClaimCategory("Built a shared library of accessible forms"), "Projects");
  assert.equal(classifyClaimCategory("Misc note"), "Unsorted");
});

test("extractClaimMetadata extracts known tags, hashtags, and entities", () => {
  const meta = extractClaimMetadata(
    "Reduced Redis API latency by 40% at Alder using #caching and TypeScript.",
    { employer: "Alder" },
  );
  assert.ok(meta.tags.includes("redis"));
  assert.ok(meta.tags.includes("caching"));
  assert.ok(meta.tags.includes("typescript"));
  assert.ok(meta.entities.includes("Alder"));
});

test("matchClaimToFacts scores overlap and numeric fidelity accurately", () => {
  const facts = [
    {
      id: "f-latency",
      category: "Metrics",
      text: "Reduced API p99 latency by 40% using Redis caching",
      revision: 2,
      status: "verified",
      tags: ["redis", "latency"],
      entities: ["Alder"],
    },
    {
      id: "f-forms",
      category: "Projects",
      text: "Built a shared library of accessible forms",
      revision: 1,
      status: "verified",
      tags: ["accessibility", "forms"],
    },
  ];
  const hits = matchClaimToFacts("Cut API p99 latency 40% with Redis at Alder", facts);
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].factId, "f-latency");
  assert.ok(hits[0].confidence >= 60);
  assert.equal(matchClaimToFacts("Completely unrelated cooking recipe", facts).length, 0);
});

test("groundClaimOrRecreate links high-confidence matches and auto-recreates unverified candidates", () => {
  const existing = [
    {
      id: "f1",
      category: "Metrics",
      text: "Redesigned intake flow cutting registration from 9 minutes to 6",
      revision: 1,
      status: "verified",
    },
  ];
  const linked = groundClaimOrRecreate(
    { text: "Redesigned intake flow cutting registration from 9 minutes to 6", origin: "auto" },
    existing,
  );
  assert.equal(linked.createdFact, undefined);
  assert.equal(linked.links[0].factId, "f1");
  assert.equal(linked.links[0].strength, "strong");

  let seq = 0;
  const recreated = groundClaimOrRecreate(
    {
      text: "Authored quarterly WCGA audit notes for triage handoffs",
      sectionTitle: "Experience",
      origin: "mcp",
      createId: () => `gen-${++seq}`,
    },
    existing,
  );
  assert.ok(recreated.createdFact);
  assert.equal(recreated.createdFact.id, "gen-1");
  assert.equal(recreated.createdFact.status, "unverified");
  assert.equal(recreated.createdFact.sourceKind, "mcp");
  assert.equal(recreated.links[0].factId, "gen-1");
});

test("generateHeuristicEdges creates capped auto tag_or_entity and similarity edges without self-loops", () => {
  const facts = [
    { id: "a", category: "Metrics", text: "Cut Redis API latency 40%", revision: 1, tags: ["redis", "latency"], entities: ["Alder"] },
    { id: "b", category: "Projects", text: "Built Redis caching layer for API", revision: 1, tags: ["redis", "latency"], entities: ["Alder"] },
    { id: "c", category: "Stories", text: "Improved API latency with caching queue", revision: 1, tags: ["api"] },
  ];
  const edges = generateHeuristicEdges(facts, []);
  assert.ok(edges.some((e) => e.type === "tag_or_entity" && e.auto === true));
  assert.ok(edges.some((e) => e.type === "similarity" && e.auto === true));
  assert.ok(edges.every((e) => e.from !== e.to && /^[\w-]{1,100}$/.test(e.id)));
  const again = generateHeuristicEdges(facts, edges);
  assert.equal(again.length, edges.length);
});

test("extractFactsFromDraft decomposes visible claims, skips hidden subtrees, and is idempotent", () => {
  const draft = createDraft({
    id: "d1",
    name: "Fictional Alder",
    folderId: "f",
    design: { font: "Inter" },
    children: [
      {
        id: "exp",
        type: "section",
        text: "Experience",
        children: [
          { id: "r1", type: "role", text: "Senior product designer, Alder | 2022 – Present" },
          { id: "b1", type: "bullet", text: "Redesigned the intake flow, cutting registration from 9 minutes to 6." },
          { id: "b-hidden", type: "bullet", text: "Secret private draft note", hidden: true },
        ],
      },
      {
        id: "edu",
        type: "section",
        text: "Education",
        children: [
          { id: "e1", type: "paragraph", text: "BA, Interaction Design — Northbridge College of Art" },
        ],
      },
    ],
  });
  let seq = 0;
  const first = extractFactsFromDraft(draft, [], [], { createId: () => `f-${++seq}` });
  assert.equal(first.createdCount, 3);
  assert.equal(first.linkedCount, 3);
  assert.equal(first.draftChanged, true);
  assert.ok(first.facts.every((f) => !f.text.includes("Secret private")));
  assert.ok(first.edges.some((e) => e.type === "part_of"));

  // Second run is completely idempotent
  const second = extractFactsFromDraft(first.draft, first.facts, first.edges, { createId: () => `f-${++seq}` });
  assert.equal(second.createdCount, 0);
  assert.equal(second.linkedCount, 0);
  assert.equal(second.draftChanged, false);

  // groundDraftClaims only touches ungrounded claims
  const grounded = groundDraftClaims(
    createDraft({
      id: "d2",
      name: "Second",
      folderId: "f",
      design: { font: "Inter" },
      children: [{ id: "new-b", type: "bullet", text: "Shipped mobile onboarding checklist" }],
    }),
    first.facts,
    first.edges,
    { origin: "auto", createId: () => `g-${++seq}` },
  );
  assert.equal(grounded.createdCount, 1);
  assert.equal(grounded.draft.children[0].grounding[0].origin, "auto");
});
