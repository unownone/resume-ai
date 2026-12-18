import test from "node:test";
import assert from "node:assert/strict";
import {
  experienceGroupingSuggestions,
  isExperienceSection,
  normalizeExperienceTree,
} from "./experience.mjs";
import { acceptPatch, compareDrafts, createDraft, forkDraft, mergeDrafts, proposePatch, selectNode } from "./index.mjs";

const n = (id, type, text, extra = {}) => ({ id, type, text, ...extra });
const bullet = n("delivery", "bullet", "**Reduced latency** at [Example](https://example.com)", {
  style: { color: "#003300" },
  factId: "fictional-fact",
});
const legacy = [
  n("header", "header", "Sam Rivera"),
  n("jobs", "section", "WORK EXPERIENCE", {
    children: [
      n("acme", "subtitle", "Example Systems"),
      n("team", "bullet", "Joined product infrastructure."),
      n("ii", "role", "Engineer II | 2025–Present"),
      bullet,
      n("latency", "bullet", "Worked with latency budgets."),
      n("i", "role", "Engineer I | 2023–2025"),
      n("feature", "bullet", "Shipped a fictional feature."),
      n("other", "subtitle", "Other Systems"),
      n("one", "bullet", "Built tests."),
    ],
  }),
  n("list_delivery", "paragraph", "Existing ID must be kept"),
];
const draftFor = (children) =>
  createDraft({ id: "draft", name: "Fictional resume", folderId: "inbox", children });
const flat = (nodes) => nodes.flatMap((node) => [node, ...flat(node.children ?? [])]);

test("legacy grouping preserves texts, metadata, original IDs and display order", () => {
  const before = structuredClone(legacy);
  assert.deepEqual(experienceGroupingSuggestions(legacy), [{ sectionId: "jobs" }]);
  const grouped = normalizeExperienceTree(legacy, { sectionId: "jobs" });
  const work = grouped[1];
  const [first, second] = work.children;
  assert.equal(work.kind, "experience");
  assert.equal(first.type, "experience");
  assert.equal(second.type, "experience");
  assert.deepEqual(first.children.map((node) => node.type), ["list", "role", "role"]);
  const firstRole = first.children[1];
  assert.equal(firstRole.id, "ii");
  assert.equal(firstRole.children[0].id, "list_delivery_2");
  assert.deepEqual(firstRole.children[0].children, [bullet, legacy[1].children[4]]);
  assert.deepEqual(
    flat(grouped).filter((node) => node.type !== "list").map(({ id, text }) => ({ id, text })),
    flat(legacy).map(({ id, text }) => ({ id, text })),
  );
  assert.deepEqual(legacy, before);
  assert.deepEqual(draftFor(grouped).children, grouped);
  assert.equal(normalizeExperienceTree(grouped), grouped);
  assert.deepEqual(experienceGroupingSuggestions(grouped), []);
  assert.equal(isExperienceSection({ ...work, text: "Selected professional work" }), true);
});

test("a flat role can become a standalone experience without fabricating an employer", () => {
  const nodes = [
    n("career", "section", "Employment", {
      children: [n("single", "role", "Engineer at Example"), n("shipped", "bullet", "Worked.")],
    }),
  ];
  const single = normalizeExperienceTree(nodes)[0].children[0];
  assert.equal(single.type, "experience");
  assert.equal(single.text, "Engineer at Example");
  assert.equal(single.children[0].children[0].id, "shipped");
  assert.deepEqual(draftFor(nodes).children, nodes);
});

test("ambiguous legacy tree does not offer grouping or change visibility", () => {
  for (const children of [
    [n("orphan", "bullet", "No parent"), n("company", "subtitle", "Example")],
    [n("company", "subtitle", "Example", { hidden: true }), n("public", "bullet", "Keep visible")],
    [n("company", "subtitle", "Example"), n("aside", "contact", "Do not guess")],
  ]) {
    const nodes = [n("career", "section", "Experience", { children })];
    assert.equal(normalizeExperienceTree(nodes), nodes);
    assert.deepEqual(experienceGroupingSuggestions(nodes), []);
  }
});

test("canonical writes reject accidentally flattened or wrongly nested experience", () => {
  const nodes = [
    n("career", "section", "Renamed", {
      kind: "experience",
      children: [n("orphan", "bullet", "Should not be directly inside the section")],
    }),
  ];
  assert.throws(() => draftFor(nodes), /Invalid experience tree/);
  const bad = normalizeExperienceTree(legacy);
  bad[1].children[0].children[0].children[0].children = [n("deeper", "role", "Wrong")];
  assert.throws(() => draftFor(bad), /cannot be inside bullet/);
});

test("scoped proposals preserve matching formatting and clear stale formatting", () => {
  const nodes = normalizeExperienceTree(legacy);
  const leaf = nodes[1].children[0].children[1].children[0].children[0];
  const d = draftFor(nodes);
  const selected = selectNode(d, leaf.id);
  assert.equal(selected.node.factId, undefined);
  const richText = [{ text: "Validated", bold: true }, { text: " release." }];
  assert.throws(() => proposePatch(selected, [{ blockId: leaf.id, text: "No", richText }]), /text/i);
  const apply = (draft, text, richText) => {
    const sel = selectNode(draft, leaf.id);
    return acceptPatch(draft, sel, proposePatch(sel, [{
      blockId: leaf.id,
      text,
      ...(richText ? { richText } : {}),
    }]));
  };
  const changed = apply(d, "Validated release.", richText);
  assert.deepEqual(selectNode(changed, leaf.id).node.richText, richText);
  const unchanged = apply(changed, "Validated release.");
  assert.deepEqual(selectNode(unchanged, leaf.id).node.richText, richText);
  assert.equal(selectNode(apply(changed, "Updated."), leaf.id).node.richText, undefined);
});

test("fork compare preserves strings for display and merges formatting-only changes", () => {
  const d = draftFor(normalizeExperienceTree(legacy));
  const target = forkDraft(d, { id: "target", name: "Target" });
  const incoming = forkDraft(d, { id: "source", name: "Source" });
  const selected = selectNode(incoming, "team");
  const runs = [{ text: selected.node.text, italic: true }];
  const proposal = proposePatch(selected, [{ blockId: "team", text: selected.node.text, richText: runs }]);
  const edited = acceptPatch(incoming, selected, proposal);
  const changes = compareDrafts(d, target, edited);
  assert.equal(changes[0].incoming, "Joined product infrastructure.");
  assert.deepEqual(changes[0].incomingRichText, runs);
  const merged = mergeDrafts(d, target, edited, {
    baseRevision: target.revision,
    sourceRevision: edited.revision,
    blockIds: ["team"],
  });
  assert.deepEqual(selectNode(merged.draft, "team").node.richText, runs);
});
