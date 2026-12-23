import { applicableEditableFlowPlan } from "./flow-layout.ts";
// Pure operations shared by the editor and MCP. Callers authorize draft and
// fact access before reading records and persist with a revision precondition.
import { validateExperienceTree } from "./experience.ts";
import { validateRichText } from "./rich-text.ts";
import type {
  DraftReference, KnowledgeEdge, KnowledgeFact, KnowledgeGraph, ResumeChange,
  ResumeDesign, ResumeDraft, ResumeNode, ResumePatch, ResumeSelection,
  ResumeTextEdit, RichTextRun,
} from "./types.ts";
export type * from "./types.ts";

type IndexedNode = { node: ResumeNode; siblings: ResumeNode[] };
type DraftInput = Pick<ResumeDraft, "id" | "name" | "folderId"> &
  Partial<Pick<ResumeDraft, "children" | "design" | "photo">>;
type DraftIdentity = Pick<ResumeDraft, "id" | "name">;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function label(value: unknown): string {
  check(
    typeof value === "string" && value.trim().length > 0,
    "Expected non-empty name or ID",
  );
  return value;
}

function revision(number: number): number {
  check(Number.isSafeInteger(number) && number > 0, "Invalid revision");
  return number;
}

function validateText(text: unknown): string {
  check(typeof text === "string", "Invalid text");
  return text;
}

function indexTree(children: ResumeNode[], index = new Map<string, IndexedNode>(), depth = 0): Map<string, IndexedNode> {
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

export function createDraft<TDesign extends Partial<ResumeDesign>>(input: Omit<DraftInput, "design"> & { design: TDesign }): ResumeDraft<TDesign>;
export function createDraft(input: DraftInput): ResumeDraft;
export function createDraft({
  id,
  name,
  folderId,
  children = [],
  design = {},
  photo,
}: DraftInput): ResumeDraft {
  for (const { node } of indexTree(children).values()) {
    if (node.richText !== undefined) validateRichText(node.richText, node.text);
  }
  validateExperienceTree(children);
  check(design.flowPlan===undefined||!!applicableEditableFlowPlan({children,design,photo}),"Reviewed source flow no longer matches the visible roots or is incompatible with the template or portrait.");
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

function ref(draft: ResumeDraft): DraftReference {
  return { draftId: label(draft.id), revision: revision(draft.revision) };
}

export function forkDraft<TDesign extends Partial<ResumeDesign>>(draft: ResumeDraft<TDesign>, { id, name }: DraftIdentity): ResumeDraft<TDesign> {
  check(id !== draft.id, "Fork requires a new ID");
  return {
    ...createDraft({ ...draft, id, name }),
    origin: ref(draft),
    parents: [ref(draft)],
  };
}

export function knowledgeGraph(facts: KnowledgeFact[] = [], edges: KnowledgeEdge[] = []): KnowledgeGraph {
  const ids = new Set<string>();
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

export function projectVisibleNode({
  id, type, text, children = [], kind, dates, trailingDetail, pageBreakBefore, richText, typography, listStyle, style,
}: ResumeNode): ResumeNode {
  return {
    id, type, text,
    ...(kind !== undefined ? { kind } : {}),
    ...(dates !== undefined ? { dates } : {}),
    ...(trailingDetail !== undefined ? { trailingDetail: structuredClone(trailingDetail) } : {}),
    ...(pageBreakBefore !== undefined ? { pageBreakBefore } : {}),
    ...(richText !== undefined ? { richText: structuredClone(richText) } : {}),
    ...(typography !== undefined ? { typography: structuredClone(typography) } : {}),
    ...(listStyle !== undefined ? { listStyle: structuredClone(listStyle) } : {}),
    ...(style !== undefined ? { style: structuredClone(style) } : {}),
    children: children.filter((child) => !child.hidden).map(projectVisibleNode),
  };
}

// Limit the model context to visible text under the selected node and explicitly
// attached facts. Do not traverse graph edges into other private evidence.
export function selectNode(
  draft: ResumeDraft,
  nodeId: string,
  graph: KnowledgeGraph = knowledgeGraph(),
  factIds: readonly string[] = [],
): ResumeSelection {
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

function validateEdits(node: ResumeNode, edits: readonly ResumeTextEdit[]): ResumeTextEdit[] {
  const scope = indexTree([node]);
  const seen = new Set<string>();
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

export function proposePatch({ draftId, baseRevision, node }: ResumeSelection, edits: readonly ResumeTextEdit[]): ResumePatch {
  return {
    draftId,
    baseRevision,
    nodeId: node.id,
    edits: validateEdits(node, edits),
  };
}

// Retrieve the original selection from trusted client/session state. Never
// substitute a selection supplied by the model. Recompute scope on acceptance.
export function acceptPatch<TDraft extends ResumeDraft>(draft: TDraft, selection: ResumeSelection, proposal: ResumePatch): TDraft {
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
    const node = blocks.get(blockId)?.node;
    check(node, "Outside selection or duplicate target");
    if (richText !== undefined) node.richText = richText;
    else if (node.text !== text) delete node.richText;
    node.text = text;
  }
  delete next.cherryPick;
  next.parents = [ref(draft)];
  next.revision = revision(next.revision + 1);
  return next;
}

export function moveNode<TDraft extends ResumeDraft>(draft: TDraft, { baseRevision, blockId, beforeId }: { baseRevision: number; blockId: string; beforeId: string | null }): TDraft {
  check(revision(draft.revision) === baseRevision, "Revision conflict");
  const next = structuredClone(draft);
  const index = indexTree(next.children);
  const source = index.get(blockId);
  const destination = beforeId === null ? undefined : index.get(beforeId);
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
type TextValue = { text: string; richText?: RichTextRun[] };
type Snapshot =
  | { blockId: string; field: "text"; value: TextValue }
  | { blockId: string | null; field: "order"; value: string[] };

function snapshotFields(draft: ResumeDraft): Map<string, Snapshot> {
  indexTree(draft.children);
  const fields = new Map<string, Snapshot>();
  function visit(blockId: string | null, children: ResumeNode[]) {
    fields.set(JSON.stringify([blockId, "order"]), {
      blockId, field: "order", value: children.map((child) => child.id),
    });
    for (const node of children) {
      fields.set(JSON.stringify([node.id, "text"]), {
        blockId: node.id,
        field: "text",
        value: node.richText === undefined
          ? { text: node.text }
          : { text: node.text, richText: node.richText },
      });
      visit(node.id, node.children ?? []);
    }
  }
  visit(null, draft.children);
  return fields;
}

export function compareDrafts(base: ResumeDraft, target: ResumeDraft, source: ResumeDraft): ResumeChange[] {
  const ancestor = snapshotFields(base);
  const ours = snapshotFields(target);
  const theirs = snapshotFields(source);
  const changes: ResumeChange[] = [];
  const same = (a: Snapshot["value"], b: Snapshot["value"]) => JSON.stringify(a) === JSON.stringify(b);
  for (const fields of [ours, theirs]) {
    check(
      fields.size === ancestor.size,
      "Structural merge requires manual review",
    );
  }
  for (const [key, original] of ancestor) {
    const local = ours.get(key);
    const incoming = theirs.get(key);
    check(local && incoming, "Structural merge requires manual review");
    if (original.field === "order") {
      check(local.field === "order" && incoming.field === "order", "Structural merge requires manual review");
      const members = (list: string[]) => JSON.stringify([...list].sort());
      check(
        members(original.value) === members(local.value) &&
          members(original.value) === members(incoming.value),
        "Structural merge requires manual review",
      );
      if (!same(incoming.value, original.value) && !same(incoming.value, local.value)) {
        changes.push({
          blockId: original.blockId,
          field: "order",
          original: original.value,
          local: local.value,
          incoming: incoming.value,
          conflict: !same(local.value, original.value),
        });
      }
      continue;
    }
    check(local.field === "text" && incoming.field === "text", "Structural merge requires manual review");
    if (same(incoming.value, original.value) || same(incoming.value, local.value)) continue;
    changes.push({
      blockId: original.blockId,
      field: "text",
      original: original.value.text,
      local: local.value.text,
      incoming: incoming.value.text,
      ...([original.value, local.value, incoming.value].some((value) => value.richText !== undefined)
        ? {
            originalRichText: original.value.richText ?? null,
            localRichText: local.value.richText ?? null,
            incomingRichText: incoming.value.richText ?? null,
          }
        : {}),
      conflict: !same(local.value, original.value),
    });
  }
  return changes;
}

export function mergeDrafts<TDraft extends ResumeDraft>(
  base: ResumeDraft,
  target: TDraft,
  source: ResumeDraft,
  { baseRevision, sourceRevision, blockIds }: {
    baseRevision: number; sourceRevision: number; blockIds: readonly (string | null)[];
  },
): { draft: TDraft; conflicts: ResumeChange[] } {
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
  const indexed = (id: string): ResumeNode => {
    const entry = index.get(id);
    check(entry, "Structural merge requires manual review");
    return entry.node;
  };
  for (const change of changes) {
    if (change.field === "text") {
      const node = indexed(change.blockId);
      node.text = change.incoming;
      if (change.incomingRichText == null) delete node.richText;
      else node.richText = validateRichText(change.incomingRichText, change.incoming);
    } else {
      const reordered = change.incoming.map(indexed);
      if (change.blockId === null) next.children = reordered;
      else indexed(change.blockId).children = reordered;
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
