// Pure operations shared by the editor and MCP. Callers authorize draft and
// fact access before reading records and persist with a revision precondition.
import { validateExperienceTree } from "./experience.mjs";
import { validateRichText } from "./rich-text.mjs";

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function label(value) {
  check(
    typeof value === "string" && value.trim().length > 0,
    "Expected non-empty name or ID",
  );
  return value;
}

function revision(number) {
  check(Number.isSafeInteger(number) && number > 0, "Invalid revision");
  return number;
}

function validateText(text) {
  check(typeof text === "string", "Invalid text");
  return text;
}

function indexTree(children, index = new Map(), depth = 0) {
  check(Array.isArray(children) && depth < 32, "Invalid tree");
  for (const node of children) {
    const id = label(node.id);
    check(!index.has(id), "Duplicate block ID");
    label(node.type);
    validateText(node.text);
    index.set(id, { node, siblings: children });
    if (node.children !== undefined) indexTree(node.children, index, depth + 1);
  }
  return index;
}

export function createDraft({
  id,
  name,
  folderId,
  children = [],
  design = {},
  photo,
}) {
  for (const { node } of indexTree(children).values()) {
    if (node.richText !== undefined) validateRichText(node.richText, node.text);
  }
  validateExperienceTree(children);
  return structuredClone({
    id: label(id),
    name: label(name),
    folderId: label(folderId),
    revision: 1,
    ...(photo ? {photo}:{}),
    children,
    design,
  });
}

function ref(draft) {
  return { draftId: label(draft.id), revision: revision(draft.revision) };
}

export function forkDraft(draft, { id, name }) {
  check(id !== draft.id, "Fork requires a new ID");
  return {
    ...createDraft({ ...draft, id, name }),
    origin: ref(draft),
    parents: [ref(draft)],
  };
}

export function knowledgeGraph(facts = [], edges = []) {
  const ids = new Set();
  for (const fact of facts) {
    check(!ids.has(label(fact.id)), "Duplicate fact ID");
    ids.add(fact.id);
    label(fact.category);
    validateText(fact.text);
    revision(fact.revision);
  }
  for (const edge of edges) {
    check(ids.has(edge.from) && ids.has(edge.to), "Unknown fact endpoint");
    label(edge.type);
  }
  return structuredClone({ facts, edges });
}

export function projectVisibleNode({ id, type, text, children = [], ...fields }) {
  const visible = { id, type, text };
  for (const key of ["kind", "dates", "richText", "typography", "listStyle", "style"])
    if (fields[key] !== undefined) visible[key] = structuredClone(fields[key]);
  return {
    ...visible,
    children: children.filter((child) => !child.hidden).map(projectVisibleNode),
  };
}

// Limit the model context to visible text under the selected node and explicitly
// attached facts. Do not traverse graph edges into other private evidence.
export function selectNode(
  draft,
  nodeId,
  graph = knowledgeGraph(),
  factIds = [],
) {
  const root = indexTree(draft.children).get(nodeId)?.node;
  check(root && !root.hidden, "Unavailable selection");
  // An explicitly selected child of a hidden ancestor is private too.
  const visible = draft.children.filter((node) => !node.hidden).map(projectVisibleNode);
  const node = indexTree(visible).get(nodeId)?.node;
  check(node, "Unavailable selection");
  const included = new Set(factIds);
  const facts = graph.facts
    .filter((f) => included.has(f.id))
    .map(({ id, category, revision, text }) => ({
      id,
      category,
      revision,
      text,
    }));
  check(facts.length === included.size, "Unknown requested fact");
  const edges = graph.edges
    .filter((e) => included.has(e.from) && included.has(e.to))
    .map(({ from, to, type }) => ({ from, to, type }));
  return {
    draftId: draft.id,
    baseRevision: revision(draft.revision),
    node,
    facts,
    edges,
  };
}

function validateEdits(node, edits) {
  const scope = indexTree([node]);
  const seen = new Set();
  check(Array.isArray(edits) && edits.length, "Empty proposal");
  return edits.map((edit) => {
    check(
      Object.keys(edit).every((k) => ["blockId", "text", "richText"].includes(k)),
      "Only text edits are allowed",
    );
    const { blockId, text, richText } = edit;
    check(
      scope.has(blockId) && !seen.has(blockId),
      "Outside selection or duplicate target",
    );
    seen.add(blockId);
    return {
      blockId,
      text: validateText(text),
      ...(richText !== undefined ? { richText: validateRichText(richText, text) } : {}),
    };
  });
}

export function proposePatch({ draftId, baseRevision, node }, edits) {
  return {
    draftId,
    baseRevision,
    nodeId: node.id,
    edits: validateEdits(node, edits),
  };
}

// Retrieve the original selection from trusted client/session state. Never
// substitute a selection supplied by the model. Recompute scope on acceptance.
export function acceptPatch(draft, selection, proposal) {
  check(
    draft.id === selection.draftId &&
      proposal.draftId === draft.id &&
      proposal.nodeId === selection.node.id,
    "Selection mismatch",
  );
  check(
    draft.revision === selection.baseRevision &&
      draft.revision === proposal.baseRevision,
    "Revision conflict",
  );
  const current = selectNode(draft, selection.node.id);
  const edits = validateEdits(current.node, proposal.edits);
  const next = structuredClone(draft);
  const blocks = indexTree(next.children);
  for (const { blockId, text, richText } of edits) {
    const node = blocks.get(blockId).node;
    if (richText !== undefined) node.richText = richText;
    else if (node.text !== text) delete node.richText;
    node.text = text;
  }
  delete next.cherryPick;
  next.parents = [ref(draft)];
  next.revision = revision(next.revision + 1);
  return next;
}

export function moveNode(draft, { baseRevision, blockId, beforeId }) {
  check(revision(draft.revision) === baseRevision, "Revision conflict");
  const next = structuredClone(draft);
  const index = indexTree(next.children);
  const source = index.get(blockId);
  const destination = index.get(beforeId);
  check(
    source &&
      (beforeId === null ||
        (destination &&
          source.siblings === destination.siblings &&
          blockId !== beforeId)),
    "Expected sibling destination or null for end",
  );
  const { node, siblings } = source;
  siblings.splice(siblings.indexOf(node), 1);
  siblings.splice(
    destination ? siblings.indexOf(destination.node) : siblings.length,
    0,
    node,
  );
  delete next.cherryPick;
  next.parents = [ref(draft)];
  next.revision = revision(next.revision + 1);
  return next;
}

// Storage must supply a verified common ancestor. Compare text by stable ID
// and treat each sibling order as a unit. Null identifies the root list.
// Insertion, deletion and reparenting need a structural editor.
function snapshotFields(draft) {
  indexTree(draft.children);
  const fields = new Map();
  function visit(blockId, children) {
    fields.set(
      JSON.stringify([blockId, "order"]),
      children.map((c) => c.id),
    );
    for (const node of children) {
      fields.set(
        JSON.stringify([node.id, "text"]),
        node.richText === undefined
          ? node.text
          : { text: node.text, richText: node.richText },
      );
      visit(node.id, node.children ?? []);
    }
  }
  visit(null, draft.children);
  return fields;
}

export function compareDrafts(base, target, source) {
  const ancestor = snapshotFields(base);
  const ours = snapshotFields(target);
  const theirs = snapshotFields(source);
  const changes = [];
  for (const fields of [ours, theirs]) {
    check(
      fields.size === ancestor.size,
      "Structural merge requires manual review",
    );
  }
  for (const [key, original] of ancestor) {
    const [blockId, field] = JSON.parse(key);
    const local = ours.get(key);
    const incoming = theirs.get(key);
    check(
      local !== undefined && incoming !== undefined,
      "Structural merge requires manual review",
    );
    if (field === "order") {
      const members = (list) => JSON.stringify([...list].sort());
      check(
        members(original) === members(local) &&
          members(original) === members(incoming),
        "Structural merge requires manual review",
      );
    }
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    if (same(incoming, original) || same(incoming, local)) continue;
    const value = (entry) =>
      field === "text" && typeof entry === "object" ? entry.text : entry;
    const runs = (entry) => typeof entry === "object" ? entry.richText : undefined;
    changes.push({
      blockId,
      field,
      original: value(original),
      local: value(local),
      incoming: value(incoming),
      ...(field === "text" && [original, local, incoming].some(runs)
        ? {
            originalRichText: runs(original) ?? null,
            localRichText: runs(local) ?? null,
            incomingRichText: runs(incoming) ?? null,
          }
        : {}),
      conflict: !same(local, original),
    });
  }
  return changes;
}

export function mergeDrafts(
  base,
  target,
  source,
  { baseRevision, sourceRevision, blockIds },
) {
  check(
    target.revision === baseRevision && source.revision === sourceRevision,
    "Revision conflict",
  );
  check(target.id !== source.id, "Expected separate drafts");
  check(
    Array.isArray(blockIds) && blockIds.length > 0,
    "Select changes to merge",
  );
  const available = compareDrafts(base, target, source);
  const changes = available.filter((c) => blockIds.includes(c.blockId));
  check(
    blockIds.every((id) => changes.some((c) => c.blockId === id)),
    "Unknown change",
  );
  const conflicts = changes.filter((c) => c.conflict);
  if (conflicts.length) return { draft: target, conflicts };
  const next = structuredClone(target);
  const index = indexTree(next.children);
  for (const { blockId, field, incoming, incomingRichText } of changes) {
    if (field === "text") {
      const node = index.get(blockId).node;
      node.text = incoming;
      if (incomingRichText == null) delete node.richText;
      else node.richText = validateRichText(incomingRichText, incoming);
    } else {
      const reordered = incoming.map((id) => index.get(id).node);
      if (blockId === null) next.children = reordered;
      else index.get(blockId).node.children = reordered;
    }
  }
  next.revision = revision(next.revision + 1);
  // A partial merge must not make the whole source an ancestor. Otherwise
  // the next comparison can silently lose changes the user skipped.
  delete next.cherryPick;
  next.parents = [ref(target)];
  if (changes.length === available.length) next.parents.push(ref(source));
  else next.cherryPick = { source: ref(source), blockIds: [...blockIds] };
  return { draft: next, conflicts: [] };
}
