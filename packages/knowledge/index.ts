import type {
  FactLink,
  FactSourceKind,
  FactStatus,
  GroundingOrigin,
  GroundingStrength,
  KnowledgeEdge,
  KnowledgeFact,
  KnowledgeGraph,
  ResumeDraft,
  ResumeNode,
} from "./types.ts";
export type * from "./types.ts";
export * from "./linker.ts";

const factStatuses = new Set<FactStatus>(["verified", "unverified"]);
const factSourceKinds = new Set<FactSourceKind>([
  "manual",
  "import",
  "resume_extract",
  "auto_recreated",
  "mcp",
]);
const groundingStrengths = new Set<GroundingStrength>(["strong", "loose"]);
const groundingOrigins = new Set<GroundingOrigin>([
  "manual",
  "auto",
  "mcp",
  "ai",
  "import",
]);
const claimNodeTypes = new Set<ResumeNode["type"]>([
  "bullet",
  "paragraph",
  "role",
  "experience",
]);

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function nonEmpty(value: unknown, message = "Expected non-empty name or ID"): string {
  check(typeof value === "string" && value.trim().length > 0, message);
  return value;
}

function checkRevision(value: unknown): number {
  check(Number.isSafeInteger(value) && (value as number) > 0, "Expected positive revision");
  return value as number;
}

function checkStringList(values: unknown, label: string, maxItems = 32, maxLength = 80) {
  if (values === undefined) return;
  check(Array.isArray(values), `Expected ${label} array`);
  check(values.length <= maxItems, `${label} exceeds ${maxItems} items`);
  for (const item of values) {
    check(
      typeof item === "string" && item.trim().length > 0 && item.length <= maxLength,
      `Invalid ${label} entry`,
    );
  }
}

function fnv1a32(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Deterministic ID matching `/^[\w-]{1,100}$/` across browser, Worker, and Node. */
export function canonicalEdgeId(edge: Pick<KnowledgeEdge, "id" | "from" | "to" | "type">): string {
  if (typeof edge.id === "string" && edge.id.trim().length > 0) return edge.id;
  const key = `${edge.from}\u0000${edge.type}\u0000${edge.to}`;
  return `edge_${fnv1a32(key, 0x811c9dc5)}${fnv1a32(key, 0x050c5d1f)}`;
}

export function normalizeNodeGrounding(node: Pick<ResumeNode, "factId" | "grounding">): FactLink[] {
  const byFact = new Map<string, FactLink>();
  if (Array.isArray(node.grounding)) {
    for (const link of node.grounding) {
      if (!link || typeof link.factId !== "string" || !link.factId.trim()) continue;
      const existing = byFact.get(link.factId);
      const strength: GroundingStrength = link.strength === "loose" ? "loose" : "strong";
      const normalized: FactLink = {
        factId: link.factId,
        strength,
        ...(link.factRevision !== undefined ? { factRevision: link.factRevision } : {}),
        ...(link.confidence !== undefined ? { confidence: link.confidence } : {}),
        ...(link.origin !== undefined ? { origin: link.origin } : {}),
        ...(link.note !== undefined ? { note: link.note } : {}),
      };
      if (!existing) {
        byFact.set(link.factId, normalized);
      } else {
        const mergedStrength: GroundingStrength =
          existing.strength === "strong" || normalized.strength === "strong" ? "strong" : "loose";
        const mergedRevision =
          existing.factRevision !== undefined && normalized.factRevision !== undefined
            ? Math.max(existing.factRevision, normalized.factRevision)
            : (existing.factRevision ?? normalized.factRevision);
        const mergedConfidence =
          existing.confidence !== undefined && normalized.confidence !== undefined
            ? Math.max(existing.confidence, normalized.confidence)
            : (existing.confidence ?? normalized.confidence);
        byFact.set(link.factId, {
          ...existing,
          ...normalized,
          strength: mergedStrength,
          ...(mergedRevision !== undefined ? { factRevision: mergedRevision } : {}),
          ...(mergedConfidence !== undefined ? { confidence: mergedConfidence } : {}),
        });
      }
    }
  }
  if (typeof node.factId === "string" && node.factId.trim() && !byFact.has(node.factId)) {
    byFact.set(node.factId, { factId: node.factId, strength: "strong" });
  }
  return Array.from(byFact.values());
}

export function validateKnowledgeFact(fact: KnowledgeFact): void {
  nonEmpty(fact.id, "Expected non-empty name or ID");
  nonEmpty(fact.category, "Expected non-empty name or ID");
  check(typeof fact.text === "string", "Expected text");
  checkRevision(fact.revision);
  if (fact.status !== undefined) {
    check(factStatuses.has(fact.status), "Invalid fact status");
  }
  if (fact.sourceKind !== undefined) {
    check(factSourceKinds.has(fact.sourceKind), "Invalid fact sourceKind");
  }
  if (fact.confidence !== undefined) {
    check(
      typeof fact.confidence === "number" &&
        Number.isFinite(fact.confidence) &&
        fact.confidence >= 0 &&
        fact.confidence <= 100,
      "Confidence must be between 0 and 100",
    );
  }
  if (fact.locked !== undefined) {
    check(typeof fact.locked === "boolean", "Expected boolean locked flag");
  }
  if (fact.updatedAt !== undefined) {
    check(
      typeof fact.updatedAt === "number" && Number.isFinite(fact.updatedAt) && fact.updatedAt >= 0,
      "Invalid updatedAt timestamp",
    );
  }
  checkStringList(fact.tags, "tags");
  checkStringList(fact.entities, "entities");
}

export function validateFactLink(link: FactLink): void {
  nonEmpty(link.factId, "Expected non-empty factId");
  check(groundingStrengths.has(link.strength), "Invalid grounding strength");
  if (link.factRevision !== undefined) checkRevision(link.factRevision);
  if (link.confidence !== undefined) {
    check(
      typeof link.confidence === "number" &&
        Number.isFinite(link.confidence) &&
        link.confidence >= 0 &&
        link.confidence <= 100,
      "Confidence must be between 0 and 100",
    );
  }
  if (link.origin !== undefined) {
    check(groundingOrigins.has(link.origin), "Invalid grounding origin");
  }
  if (link.note !== undefined) {
    check(typeof link.note === "string" && link.note.length <= 200, "Invalid grounding note");
  }
}

export function validateKnowledgeEdge(
  edge: KnowledgeEdge,
  factIds: ReadonlySet<string>,
): void {
  check(factIds.has(edge.from) && factIds.has(edge.to), "Unknown fact endpoint");
  check(edge.from !== edge.to, "Self-loop edges are not allowed");
  nonEmpty(edge.type, "Expected non-empty name or ID");
  if (edge.id !== undefined) nonEmpty(edge.id, "Expected non-empty edge ID");
  if (edge.weight !== undefined) {
    check(
      typeof edge.weight === "number" &&
        Number.isFinite(edge.weight) &&
        edge.weight >= 0 &&
        edge.weight <= 1,
      "Edge weight must be between 0 and 1",
    );
  }
  if (edge.auto !== undefined) {
    check(typeof edge.auto === "boolean", "Expected boolean auto flag");
  }
}

export function validateKnowledgeGraph(
  facts: readonly KnowledgeFact[] = [],
  edges: readonly KnowledgeEdge[] = [],
): KnowledgeGraph {
  const ids = new Set<string>();
  for (const fact of facts) {
    check(!ids.has(nonEmpty(fact.id)), "Duplicate fact ID");
    validateKnowledgeFact(fact);
    ids.add(fact.id);
  }
  for (const edge of edges) {
    validateKnowledgeEdge(edge, ids);
  }
  return structuredClone({ facts: [...facts], edges: [...edges] });
}

export interface FactBacklink {
  draftId: string;
  draftName: string;
  draftRevision: number;
  nodeId: string;
  nodeType: ResumeNode["type"];
  text: string;
  strength: GroundingStrength;
  linkedRevision?: number;
  stale: boolean;
}

function visitNodes(nodes: readonly ResumeNode[], fn: (node: ResumeNode) => void): void {
  for (const node of nodes) {
    fn(node);
    if (node.children?.length) visitNodes(node.children, fn);
  }
}

export function factBacklinks(
  drafts: readonly ResumeDraft[],
  factId: string,
  currentRevision?: number,
): FactBacklink[] {
  const results: FactBacklink[] = [];
  for (const draft of drafts) {
    visitNodes(draft.children, (node) => {
      const link = normalizeNodeGrounding(node).find((item) => item.factId === factId);
      if (!link) return;
      const stale =
        currentRevision !== undefined &&
        link.factRevision !== undefined &&
        link.factRevision < currentRevision;
      results.push({
        draftId: draft.id,
        draftName: draft.name,
        draftRevision: draft.revision,
        nodeId: node.id,
        nodeType: node.type,
        text: node.text,
        strength: link.strength,
        ...(link.factRevision !== undefined ? { linkedRevision: link.factRevision } : {}),
        stale,
      });
    });
  }
  return results;
}

function dedupeStrings(values: readonly string[] | undefined): string[] | undefined {
  if (!values?.length) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of values) {
    const key = item.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item.trim());
  }
  return out.length ? out : undefined;
}

function remapNodeGrounding(
  node: ResumeNode,
  sourceId: string,
  targetId: string,
  targetRevision: number,
): ResumeNode {
  const hadLegacySource = node.factId === sourceId;
  const hasGroundingSource =
    Array.isArray(node.grounding) && node.grounding.some((link) => link.factId === sourceId);
  const children = node.children?.map((child) =>
    remapNodeGrounding(child, sourceId, targetId, targetRevision),
  );

  if (!hadLegacySource && !hasGroundingSource) {
    return children ? { ...node, children } : node;
  }

  const mappedLinks = normalizeNodeGrounding(node).map((link) =>
    link.factId === sourceId ? { ...link, factId: targetId, factRevision: targetRevision } : link,
  );
  const deduped = normalizeNodeGrounding({ grounding: mappedLinks });

  const next: ResumeNode = {
    ...node,
    ...(children ? { children } : {}),
    grounding: deduped,
  };
  if (hadLegacySource) next.factId = targetId;
  return next;
}

function stripFactFromNode(node: ResumeNode, factId: string): ResumeNode {
  const hadLegacy = node.factId === factId;
  const hadGrounding =
    Array.isArray(node.grounding) && node.grounding.some((link) => link.factId === factId);
  const children = node.children?.map((child) => stripFactFromNode(child, factId));
  if (!hadLegacy && !hadGrounding) {
    return children ? { ...node, children } : node;
  }
  const next: ResumeNode = {
    ...node,
    ...(children ? { children } : {}),
  };
  if (hadLegacy) delete next.factId;
  if (hadGrounding) {
    const remaining = node.grounding!.filter((link) => link.factId !== factId);
    if (remaining.length) next.grounding = remaining;
    else delete next.grounding;
  }
  return next;
}

export function draftReferencesFact(draft: ResumeDraft, factId: string): boolean {
  let found = false;
  visitNodes(draft.children, (node) => {
    if (found) return;
    if (normalizeNodeGrounding(node).some((link) => link.factId === factId)) found = true;
  });
  return found;
}

export function mergeFactsInWorkspace<TDraft extends ResumeDraft>(
  facts: readonly KnowledgeFact[],
  edges: readonly KnowledgeEdge[],
  drafts: readonly TDraft[],
  sourceId: string,
  targetId: string,
): { facts: KnowledgeFact[]; edges: KnowledgeEdge[]; drafts: TDraft[] } {
  check(sourceId !== targetId, "Cannot merge a fact into itself");
  const source = facts.find((f) => f.id === sourceId);
  const target = facts.find((f) => f.id === targetId);
  check(source && target, "Unknown fact");

  const mergedTags = dedupeStrings([...(target.tags ?? []), ...(source.tags ?? [])]);
  const mergedEntities = dedupeStrings([...(target.entities ?? []), ...(source.entities ?? [])]);
  const nextTargetRevision = target.revision + 1;
  const nextTarget: KnowledgeFact = {
    ...structuredClone(target),
    revision: nextTargetRevision,
    ...(mergedTags ? { tags: mergedTags } : {}),
    ...(mergedEntities ? { entities: mergedEntities } : {}),
    updatedAt: Date.now(),
  };

  const nextFacts = facts
    .filter((f) => f.id !== sourceId)
    .map((f) => (f.id === targetId ? nextTarget : structuredClone(f)));

  const seenEdges = new Set<string>();
  const nextEdges: KnowledgeEdge[] = [];
  for (const edge of edges) {
    const from = edge.from === sourceId ? targetId : edge.from;
    const to = edge.to === sourceId ? targetId : edge.to;
    if (from === to) continue;
    const tupleKey = `${from}\u0000${edge.type}\u0000${to}`;
    if (seenEdges.has(tupleKey)) continue;
    seenEdges.add(tupleKey);
    const remapped: KnowledgeEdge = {
      ...structuredClone(edge),
      from,
      to,
      id:
        edge.from === sourceId || edge.to === sourceId
          ? canonicalEdgeId({ from, to, type: edge.type })
          : canonicalEdgeId(edge),
    };
    nextEdges.push(remapped);
  }

  const nextDrafts = drafts.map((draft) => ({
    ...draft,
    children: draft.children.map((node) =>
      remapNodeGrounding(node, sourceId, targetId, nextTargetRevision),
    ),
  }));

  return { facts: nextFacts, edges: nextEdges, drafts: nextDrafts };
}

export function removeFactReferences<TDraft extends ResumeDraft>(
  edges: readonly KnowledgeEdge[],
  drafts: readonly TDraft[],
  factId: string,
): { edges: KnowledgeEdge[]; drafts: TDraft[] } {
  const nextEdges = edges
    .filter((edge) => edge.from !== factId && edge.to !== factId)
    .map((edge) => structuredClone(edge));
  const nextDrafts = drafts.map((draft) => ({
    ...draft,
    children: draft.children.map((node) => stripFactFromNode(node, factId)),
  }));
  return { edges: nextEdges, drafts: nextDrafts };
}

export interface GraphSummary {
  totalFacts: number;
  verifiedFacts: number;
  unverifiedFacts: number;
  byCategory: Record<string, number>;
  edgeCount: number;
  groundedClaims: number;
  ungroundedClaims: number;
}

export function graphSummary(
  facts: readonly KnowledgeFact[],
  edges: readonly KnowledgeEdge[],
  drafts: readonly ResumeDraft[],
): GraphSummary {
  let verifiedFacts = 0;
  let unverifiedFacts = 0;
  const byCategory: Record<string, number> = {};
  for (const fact of facts) {
    if (fact.status === "unverified") unverifiedFacts++;
    else verifiedFacts++;
    const key = fact.category.trim();
    byCategory[key] = (byCategory[key] ?? 0) + 1;
  }
  let groundedClaims = 0;
  let ungroundedClaims = 0;
  const factIds = new Set(facts.map((f) => f.id));
  for (const draft of drafts) {
    visitNodes(draft.children, (node) => {
      if (!claimNodeTypes.has(node.type) || !node.text.trim()) return;
      const hasValidLink = normalizeNodeGrounding(node).some((link) => factIds.has(link.factId));
      if (hasValidLink) groundedClaims++;
      else ungroundedClaims++;
    });
  }
  return {
    totalFacts: facts.length,
    verifiedFacts,
    unverifiedFacts,
    byCategory,
    edgeCount: edges.length,
    groundedClaims,
    ungroundedClaims,
  };
}
