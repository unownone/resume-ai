import { canonicalEdgeId, normalizeNodeGrounding } from "./index.ts";
import type {
  FactLink,
  FactSourceKind,
  GroundingOrigin,
  KnowledgeEdge,
  KnowledgeFact,
  ResumeDraft,
  ResumeNode,
} from "./types.ts";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have",
  "in", "into", "is", "it", "of", "on", "or", "that", "the", "their", "this",
  "to", "was", "were", "with", "across", "needed", "using", "used", "worked",
]);

const WORD_NUMBERS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5",
  six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
};

const KNOWN_TAGS = new Set([
  "accessibility", "a11y", "wcag", "design", "systems", "figma", "prototyping",
  "research", "usability", "testing", "intake", "forms", "tablets", "mobile",
  "frontend", "backend", "api", "redis", "postgres", "sql", "sqlite", "d1",
  "typescript", "javascript", "react", "node", "python", "go", "rust", "css",
  "html", "latex", "pdf", "graphql", "rest", "docker", "kubernetes", "aws",
  "cloudflare", "workers", "ci", "cd", "observability", "latency", "performance",
  "caching", "security", "oauth", "mcp", "ai", "llm", "analytics", "onboarding",
  "architecture", "navigation", "components", "tokens", "ia", "leadership",
]);

const SENTENCE_START_SKIP = new Set([
  "The", "This", "That", "Built", "Designed", "Redesigned", "Worked", "Partnered",
  "Led", "Shipped", "Launched", "Created", "Improved", "Reduced", "Increased",
  "Saved", "Cut", "Grew", "Mentored", "Coached", "Managed", "Owned", "Delivered",
  "Implemented", "Architected", "Migrated", "Authored", "Service", "Product",
  "Senior", "Staff", "Principal", "Lead", "Junior", "Experience", "Education",
  "Skills", "Profile", "Summary", "Projects", "Stories", "Metrics", "Roles",
]);

const CLAIM_NODE_TYPES = new Set<ResumeNode["type"]>([
  "experience", "role", "bullet", "paragraph",
]);

const METRIC_RE =
  /\d+\s*%|[$€£]\s*\d|\b\d+(?:\.\d+)?\s*[x×]\b|\bfrom\s+\w+\s+to\s+\w+\b|\b(?:cut|reduced|increased|grew|saved|improved|boosted|lowered|replacing|replaced)\b.*\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/iu;

const EDUCATION_RE =
  /\b(?:ba|bs|bsc|ms|msc|ma|mba|phd|bachelor|master|doctorate|university|college|institute|school of)\b/iu;

const STORY_RE =
  /\b(?:partnered|mentored|led|aligned|worked with|collaborated|coached|resolved|facilitated|negotiated|convinced|unblocked)\b/iu;

const PROJECT_RE =
  /\b(?:built|designed|redesigned|shipped|launched|architected|migrated|implemented|created|developed|scaled|refactored|automated|standardized)\b/iu;

const defaultId = () => globalThis.crypto.randomUUID();

function normalizeToken(raw: string): string {
  const lower = raw.toLowerCase();
  return WORD_NUMBERS[lower] ?? lower;
}

function contentTokens(text: string): Set<string> {
  const out = new Set<string>();
  const matches = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const raw of matches) {
    const tok = normalizeToken(raw);
    if (tok.length <= 1 && !/^\d$/.test(tok)) continue;
    if (STOPWORDS.has(tok)) continue;
    out.add(tok);
  }
  return out;
}

function numericTokens(text: string): Set<string> {
  const out = new Set<string>();
  const matches = text.match(/[\p{L}\p{N}%$€£×]+/gu) ?? [];
  for (const raw of matches) {
    const tok = normalizeToken(raw);
    if (/^\d+$/.test(tok) || /\d/.test(tok)) out.add(tok);
  }
  return out;
}

function isSkillList(text: string): boolean {
  const trimmed = text.trim();
  const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) return false;
  if (/[!?]/.test(trimmed)) return false;
  const avgWords = parts.reduce((sum, p) => sum + p.split(/\s+/).length, 0) / parts.length;
  return avgWords <= 3.2;
}

export function classifyClaimCategory(
  text: string,
  context: { sectionTitle?: string; nodeType?: ResumeNode["type"] } = {},
): string {
  const nodeType = context.nodeType;
  if (nodeType === "header" || nodeType === "subtitle" || nodeType === "contact") {
    return "Identity";
  }
  if (nodeType === "role" || nodeType === "experience") {
    return "Roles";
  }
  const section = (context.sectionTitle ?? "").trim().toLowerCase();
  if (section.includes("header") || section.includes("contact")) return "Identity";
  if (section.includes("education")) return "Education";
  if (section.includes("skill")) return "Skills";

  if (EDUCATION_RE.test(text)) return "Education";
  if (isSkillList(text)) return "Skills";
  if (METRIC_RE.test(text)) return "Metrics";
  if (section.includes("project")) return "Projects";
  if (section.includes("stor") || section.includes("leadership") || section.includes("summary") || section.includes("profile")) {
    return "Stories";
  }
  if (STORY_RE.test(text) && !PROJECT_RE.test(text)) return "Stories";
  if (PROJECT_RE.test(text)) return "Projects";
  if (STORY_RE.test(text)) return "Stories";
  return "Unsorted";
}

function dedupeCapped(items: readonly string[], max: number, lower = false): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(lower ? key : clean);
    if (out.length >= max) break;
  }
  return out;
}

export function extractClaimMetadata(
  text: string,
  context: { sectionTitle?: string; employer?: string } = {},
): { tags: string[]; entities: string[] } {
  const tags: string[] = [];
  for (const match of text.matchAll(/#([a-z0-9][a-z0-9_-]{1,30})/gi)) {
    tags.push(match[1].toLowerCase());
  }
  for (const raw of text.match(/[\p{L}\p{N}]+/gu) ?? []) {
    const lower = raw.toLowerCase();
    if (KNOWN_TAGS.has(lower)) tags.push(lower);
  }

  const entities: string[] = [];
  if (context.employer?.trim()) entities.push(context.employer.trim());
  for (const match of text.matchAll(/\b([A-Z][A-Za-z0-9]+(?:\s+[A-Z][A-Za-z0-9]+){0,2})\b/g)) {
    const candidate = match[1].trim();
    if (candidate.length < 2) continue;
    const firstWord = candidate.split(/\s+/)[0];
    if (SENTENCE_START_SKIP.has(candidate) || SENTENCE_START_SKIP.has(firstWord)) continue;
    if (KNOWN_TAGS.has(candidate.toLowerCase())) continue;
    entities.push(candidate);
  }
  return {
    tags: dedupeCapped(tags, 6, true),
    entities: dedupeCapped(entities, 6, false),
  };
}

export interface FactMatchCandidate {
  factId: string;
  factRevision: number;
  category: string;
  text: string;
  status: "verified" | "unverified";
  confidence: number;
  suggestedStrength: "strong" | "loose";
  matchedTokens: string[];
}

export function matchClaimToFacts(
  claimText: string,
  facts: readonly KnowledgeFact[],
  opts: { sectionTitle?: string; nodeType?: ResumeNode["type"]; limit?: number } = {},
): FactMatchCandidate[] {
  const claim = claimText.trim();
  if (!claim || !facts.length) return [];

  const claimLower = claim.toLowerCase();
  const cTokens = contentTokens(claim);
  const cNums = numericTokens(claim);
  const predictedCategory = classifyClaimCategory(claim, opts);
  const claimMeta = extractClaimMetadata(claim, { sectionTitle: opts.sectionTitle });
  const cEntities = new Set(claimMeta.entities.map((e) => e.toLowerCase()));
  const cTags = new Set(claimMeta.tags.map((t) => t.toLowerCase()));

  const candidates: FactMatchCandidate[] = [];
  for (const fact of facts) {
    const fLower = fact.text.trim().toLowerCase();
    const fTokens = contentTokens(`${fact.text} ${(fact.tags ?? []).join(" ")} ${(fact.entities ?? []).join(" ")}`);
    const fNums = numericTokens(fact.text);
    const matchedTokens: string[] = [];

    if (fLower && fLower === claimLower) {
      candidates.push({
        factId: fact.id,
        factRevision: fact.revision,
        category: fact.category,
        text: fact.text,
        status: fact.status ?? "verified",
        confidence: 100,
        suggestedStrength: "strong",
        matchedTokens: Array.from(cTokens).slice(0, 8),
      });
      continue;
    }

    for (const tok of cTokens) {
      if (fTokens.has(tok)) matchedTokens.push(tok);
    }
    if (!matchedTokens.length) continue;

    const minSize = Math.max(1, Math.min(cTokens.size, fTokens.size));
    const maxSize = Math.max(1, Math.max(cTokens.size, fTokens.size));
    const containment = matchedTokens.length / minSize;
    const jaccard = matchedTokens.length / maxSize;

    let numBonus = 0;
    if (cNums.size > 0 && fNums.size > 0) {
      let numHits = 0;
      for (const n of cNums) if (fNums.has(n)) numHits++;
      numBonus = (numHits / Math.max(cNums.size, fNums.size)) * 18;
    }

    let entityHits = 0;
    for (const e of fact.entities ?? []) {
      if (cEntities.has(e.toLowerCase())) entityHits++;
    }
    let tagHits = 0;
    for (const t of fact.tags ?? []) {
      if (cTags.has(t.toLowerCase())) tagHits++;
    }

    const catBonus = fact.category.toLowerCase() === predictedCategory.toLowerCase() ? 8 : 0;
    const rawScore = containment * 52 + jaccard * 30 + numBonus + Math.min(10, entityHits * 6 + tagHits * 3) + catBonus;
    const confidence = Math.max(0, Math.min(100, Math.round(rawScore)));
    if (confidence < 30) continue;

    candidates.push({
      factId: fact.id,
      factRevision: fact.revision,
      category: fact.category,
      text: fact.text,
      status: fact.status ?? "verified",
      confidence,
      suggestedStrength: confidence >= 78 ? "strong" : "loose",
      matchedTokens: matchedTokens.slice(0, 8),
    });
  }

  candidates.sort((a, b) => {
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    if (b.factRevision !== a.factRevision) return b.factRevision - a.factRevision;
    return a.factId.localeCompare(b.factId);
  });

  const limit = Math.max(1, Math.min(opts.limit ?? 8, 25));
  return candidates.slice(0, limit);
}

export function groundClaimOrRecreate(
  input: {
    text: string;
    sectionTitle?: string;
    nodeType?: ResumeNode["type"];
    employer?: string;
    origin: GroundingOrigin;
    sourceKind?: FactSourceKind;
    createId?: () => string;
  },
  facts: readonly KnowledgeFact[],
): { links: FactLink[]; createdFact?: KnowledgeFact } {
  const matches = matchClaimToFacts(input.text, facts, {
    sectionTitle: input.sectionTitle,
    nodeType: input.nodeType,
    limit: 3,
  });

  if (matches.length && matches[0].confidence >= 55) {
    const picked = [matches[0]];
    if (matches[1] && matches[1].confidence >= 70 && matches[1].factId !== matches[0].factId) {
      picked.push(matches[1]);
    }
    return {
      links: picked.map((m) => ({
        factId: m.factId,
        factRevision: m.factRevision,
        strength: m.suggestedStrength,
        confidence: m.confidence,
        origin: input.origin,
      })),
    };
  }

  const makeId = input.createId ?? defaultId;
  const category = classifyClaimCategory(input.text, {
    sectionTitle: input.sectionTitle,
    nodeType: input.nodeType,
  });
  const { tags, entities } = extractClaimMetadata(input.text, {
    sectionTitle: input.sectionTitle,
    employer: input.employer,
  });
  const confidence = input.sectionTitle ? 62 : 55;
  const createdFact: KnowledgeFact = {
    id: makeId(),
    category,
    text: input.text.trim(),
    revision: 1,
    status: "unverified",
    sourceKind: input.sourceKind ?? (input.origin === "mcp" ? "mcp" : "auto_recreated"),
    confidence,
    ...(tags.length ? { tags } : {}),
    ...(entities.length ? { entities } : {}),
    updatedAt: Date.now(),
  };

  return {
    links: [{
      factId: createdFact.id,
      factRevision: 1,
      strength: "strong",
      confidence,
      origin: input.origin,
    }],
    createdFact,
  };
}

function edgeTupleKey(from: string, to: string, type: string, symmetric: boolean): string {
  if (symmetric && from > to) return `${to}\u0000${type}\u0000${from}`;
  return `${from}\u0000${type}\u0000${to}`;
}

export function generateHeuristicEdges(
  facts: readonly KnowledgeFact[],
  existingEdges: readonly KnowledgeEdge[] = [],
): KnowledgeEdge[] {
  const result: KnowledgeEdge[] = existingEdges.map((edge) => ({
    ...edge,
    id: canonicalEdgeId(edge),
  }));
  const seen = new Set<string>();
  const connectedPairs = new Set<string>();
  for (const edge of result) {
    const symmetric = edge.type === "similarity" || edge.type === "tag_or_entity";
    seen.add(edgeTupleKey(edge.from, edge.to, edge.type, symmetric));
    const pairKey = edge.from < edge.to ? `${edge.from}\u0000${edge.to}` : `${edge.to}\u0000${edge.from}`;
    connectedPairs.add(pairKey);
  }

  const tagEntityPerFact = new Map<string, number>();
  const similarityPerFact = new Map<string, number>();
  const factTokens = facts.map((f) => contentTokens(f.text));
  const factTags = facts.map((f) => new Set((f.tags ?? []).map((t) => t.toLowerCase())));
  const factEntities = facts.map((f) => new Set((f.entities ?? []).map((e) => e.toLowerCase())));

  const tagCandidates: { from: string; to: string; weight: number }[] = [];
  const simCandidates: { from: string; to: string; weight: number }[] = [];

  for (let i = 0; i < facts.length; i++) {
    for (let j = i + 1; j < facts.length; j++) {
      const a = facts[i];
      const b = facts[j];
      if (a.id === b.id) continue;

      let sharedEntities = 0;
      for (const e of factEntities[i]) if (factEntities[j].has(e)) sharedEntities++;
      let sharedTags = 0;
      for (const t of factTags[i]) if (factTags[j].has(t)) sharedTags++;

      if (sharedEntities >= 1 || sharedTags >= 2) {
        const key = edgeTupleKey(a.id, b.id, "tag_or_entity", true);
        if (!seen.has(key)) {
          tagCandidates.push({
            from: a.id,
            to: b.id,
            weight: Math.min(0.9, Number((0.55 + sharedEntities * 0.15 + sharedTags * 0.08).toFixed(2))),
          });
        }
      }

      const pairKey = a.id < b.id ? `${a.id}\u0000${b.id}` : `${b.id}\u0000${a.id}`;
      if (!connectedPairs.has(pairKey)) {
        const ta = factTokens[i];
        const tb = factTokens[j];
        if (ta.size >= 2 && tb.size >= 2) {
          let hits = 0;
          for (const tok of ta) if (tb.has(tok)) hits++;
          const overlap = hits / Math.min(ta.size, tb.size);
          if (overlap >= 0.35 && hits >= 2) {
            const weight = Math.max(0.4, Math.min(0.85, Number(overlap.toFixed(2))));
            simCandidates.push({ from: a.id, to: b.id, weight });
          }
        }
      }
    }
  }

  tagCandidates.sort((a, b) => b.weight - a.weight);
  for (const cand of tagCandidates) {
    const ca = tagEntityPerFact.get(cand.from) ?? 0;
    const cb = tagEntityPerFact.get(cand.to) ?? 0;
    if (ca >= 3 || cb >= 3) continue;
    const key = edgeTupleKey(cand.from, cand.to, "tag_or_entity", true);
    if (seen.has(key)) continue;
    seen.add(key);
    tagEntityPerFact.set(cand.from, ca + 1);
    tagEntityPerFact.set(cand.to, cb + 1);
    const edge: KnowledgeEdge = {
      id: canonicalEdgeId({ from: cand.from, to: cand.to, type: "tag_or_entity" }),
      from: cand.from,
      to: cand.to,
      type: "tag_or_entity",
      weight: cand.weight,
      auto: true,
    };
    result.push(edge);
  }

  simCandidates.sort((a, b) => b.weight - a.weight);
  for (const cand of simCandidates) {
    const ca = similarityPerFact.get(cand.from) ?? 0;
    const cb = similarityPerFact.get(cand.to) ?? 0;
    if (ca >= 2 || cb >= 2) continue;
    const key = edgeTupleKey(cand.from, cand.to, "similarity", true);
    if (seen.has(key)) continue;
    seen.add(key);
    similarityPerFact.set(cand.from, ca + 1);
    similarityPerFact.set(cand.to, cb + 1);
    const edge: KnowledgeEdge = {
      id: canonicalEdgeId({ from: cand.from, to: cand.to, type: "similarity" }),
      from: cand.from,
      to: cand.to,
      type: "similarity",
      weight: cand.weight,
      auto: true,
    };
    result.push(edge);
  }

  return result;
}

function parseEmployerFromRoleText(text: string): string | undefined {
  const withoutDates = text.split("|")[0]?.trim() ?? "";
  const parts = withoutDates.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 1];
  return undefined;
}

export function extractFactsFromDraft<TDraft extends ResumeDraft>(
  draft: TDraft,
  existingFacts: readonly KnowledgeFact[],
  existingEdges: readonly KnowledgeEdge[] = [],
  opts: { markUnverified?: boolean; createId?: () => string } = {},
): {
  facts: KnowledgeFact[];
  edges: KnowledgeEdge[];
  draft: TDraft;
  createdCount: number;
  linkedCount: number;
  edgeCount: number;
  draftChanged: boolean;
} {
  const makeId = opts.createId ?? defaultId;
  const facts: KnowledgeFact[] = structuredClone([...existingFacts]);
  const factIds = new Set(facts.map((f) => f.id));
  const rawEdges: KnowledgeEdge[] = structuredClone([...existingEdges]);
  const edgeKeys = new Set(rawEdges.map((e) => edgeTupleKey(e.from, e.to, e.type, false)));
  let createdCount = 0;
  let linkedCount = 0;
  let draftChanged = false;

  const pushPartOf = (from: string, to: string) => {
    if (from === to) return;
    const key = edgeTupleKey(from, to, "part_of", false);
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    rawEdges.push({
      id: canonicalEdgeId({ from, to, type: "part_of" }),
      from,
      to,
      type: "part_of",
      weight: 0.9,
      auto: false,
    });
  };

  const transformList = (
    nodes: readonly ResumeNode[],
    ctx: { sectionTitle?: string; roleFactId?: string; employer?: string },
  ): ResumeNode[] => {
    let roleFactId = ctx.roleFactId;
    let employer = ctx.employer;
    return nodes.map((node) => {
      const outcome = transformNode(node, {
        sectionTitle: ctx.sectionTitle,
        roleFactId,
        employer,
      });
      if (node.type === "role" || node.type === "experience") {
        roleFactId = outcome.activeRoleFactId;
        employer = outcome.activeEmployer;
      }
      return outcome.node;
    });
  };

  const transformNode = (
    node: ResumeNode,
    ctx: { sectionTitle?: string; roleFactId?: string; employer?: string },
  ): { node: ResumeNode; activeRoleFactId?: string; activeEmployer?: string } => {
    // Hidden subtrees are strictly private and never extracted.
    if (node.hidden) {
      return { node: structuredClone(node), activeRoleFactId: ctx.roleFactId, activeEmployer: ctx.employer };
    }

    const sectionTitle = node.type === "section" ? node.text : ctx.sectionTitle;
    let activeRoleFactId = node.type === "section" ? undefined : ctx.roleFactId;
    let activeEmployer = node.type === "section" ? undefined : ctx.employer;

    const trimmed = node.text.trim();
    let updatedNode = node;

    if (CLAIM_NODE_TYPES.has(node.type) && trimmed.length > 0) {
      if (node.type === "role" || node.type === "experience") {
        activeEmployer = parseEmployerFromRoleText(trimmed) ?? activeEmployer;
      }
      const existingLinks = normalizeNodeGrounding(node).filter((l) => factIds.has(l.factId));
      let primaryFactId: string;

      if (existingLinks.length > 0) {
        primaryFactId = existingLinks[0].factId;
      } else {
        const matches = matchClaimToFacts(trimmed, facts, {
          sectionTitle,
          nodeType: node.type,
          limit: 1,
        });
        let link: FactLink;
        if (matches.length > 0 && matches[0].confidence >= 78) {
          primaryFactId = matches[0].factId;
          link = {
            factId: primaryFactId,
            factRevision: matches[0].factRevision,
            strength: "strong",
            confidence: matches[0].confidence,
            origin: "auto",
          };
          linkedCount++;
        } else {
          const category = classifyClaimCategory(trimmed, {
            sectionTitle,
            nodeType: node.type,
          });
          const { tags, entities } = extractClaimMetadata(trimmed, {
            sectionTitle,
            employer: activeEmployer,
          });
          const newFact: KnowledgeFact = {
            id: makeId(),
            category,
            text: trimmed,
            revision: 1,
            status: opts.markUnverified ? "unverified" : "verified",
            sourceKind: "resume_extract",
            confidence: opts.markUnverified ? 70 : 88,
            ...(tags.length ? { tags } : {}),
            ...(entities.length ? { entities } : {}),
            updatedAt: Date.now(),
          };
          facts.push(newFact);
          factIds.add(newFact.id);
          primaryFactId = newFact.id;
          link = {
            factId: newFact.id,
            factRevision: 1,
            strength: "strong",
            confidence: newFact.confidence,
            origin: "import",
          };
          createdCount++;
          linkedCount++;
        }
        updatedNode = {
          ...node,
          factId: primaryFactId,
          grounding: normalizeNodeGrounding({ factId: primaryFactId, grounding: [...(node.grounding ?? []), link] }),
        };
        draftChanged = true;
      }

      if (node.type === "role" || node.type === "experience") {
        activeRoleFactId = primaryFactId;
      } else if (activeRoleFactId && activeRoleFactId !== primaryFactId) {
        pushPartOf(primaryFactId, activeRoleFactId);
      }
    }

    if (node.children?.length) {
      const nextChildren = transformList(node.children, {
        sectionTitle,
        roleFactId: activeRoleFactId,
        employer: activeEmployer,
      });
      updatedNode = { ...updatedNode, children: nextChildren };
    }
    return { node: updatedNode, activeRoleFactId, activeEmployer };
  };

  const nextChildren = transformList(draft.children, {});
  const edges = generateHeuristicEdges(facts, rawEdges);
  const nextDraft: TDraft = { ...draft, children: nextChildren };

  return {
    facts,
    edges,
    draft: nextDraft,
    createdCount,
    linkedCount,
    edgeCount: edges.length - existingEdges.length,
    draftChanged,
  };
}

export function groundDraftClaims<TDraft extends ResumeDraft>(
  draft: TDraft,
  existingFacts: readonly KnowledgeFact[],
  existingEdges: readonly KnowledgeEdge[] = [],
  opts: { origin: GroundingOrigin; sourceKind?: FactSourceKind; createId?: () => string },
): {
  facts: KnowledgeFact[];
  edges: KnowledgeEdge[];
  draft: TDraft;
  createdCount: number;
  linkedCount: number;
} {
  const facts: KnowledgeFact[] = structuredClone([...existingFacts]);
  const factIds = new Set(facts.map((f) => f.id));
  let createdCount = 0;
  let linkedCount = 0;

  const transformNode = (
    node: ResumeNode,
    ctx: { sectionTitle?: string; employer?: string },
  ): ResumeNode => {
    if (node.hidden) return structuredClone(node);
    let nextCtx = ctx;
    if (node.type === "section") {
      nextCtx = { sectionTitle: node.text, employer: undefined };
    }
    const trimmed = node.text.trim();
    let updatedNode = node;
    let activeEmployer = ctx.employer;
    if (CLAIM_NODE_TYPES.has(node.type) && trimmed.length > 0) {
      if (node.type === "role" || node.type === "experience") {
        activeEmployer = parseEmployerFromRoleText(trimmed) ?? ctx.employer;
      }
      const existingLinks = normalizeNodeGrounding(node).filter((l) => factIds.has(l.factId));
      if (!existingLinks.length) {
        const res = groundClaimOrRecreate(
          {
            text: trimmed,
            sectionTitle: nextCtx.sectionTitle,
            nodeType: node.type,
            employer: activeEmployer,
            origin: opts.origin,
            sourceKind: opts.sourceKind,
            createId: opts.createId,
          },
          facts,
        );
        if (res.createdFact) {
          facts.push(res.createdFact);
          factIds.add(res.createdFact.id);
          createdCount++;
        }
        linkedCount++;
        const primary = res.links[0].factId;
        updatedNode = {
          ...node,
          factId: primary,
          grounding: res.links,
        };
      }
    }
    if (node.children?.length) {
      return {
        ...updatedNode,
        children: node.children.map((child) =>
          transformNode(child, { sectionTitle: nextCtx.sectionTitle, employer: activeEmployer }),
        ),
      };
    }
    return updatedNode;
  };

  const nextChildren = draft.children.map((n) => transformNode(n, {}));
  const edges = generateHeuristicEdges(facts, existingEdges);
  return {
    facts,
    edges,
    draft: { ...draft, children: nextChildren },
    createdCount,
    linkedCount,
  };
}

function makeLink(fact: KnowledgeFact, origin: GroundingOrigin): FactLink {
  return {
    factId: fact.id,
    factRevision: fact.revision,
    strength: "strong",
    confidence: fact.confidence ?? 100,
    origin,
  };
}

function sanitizeNodeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 80);
  return cleaned || "node";
}

export function deriveDraftChildrenFromFacts(
  selectedFacts: readonly KnowledgeFact[],
  edges: readonly KnowledgeEdge[] = [],
  opts: { baseDraft?: ResumeDraft; origin?: GroundingOrigin; createId?: () => string } = {},
): ResumeNode[] {
  const origin: GroundingOrigin = opts.origin ?? "manual";
  const makeId = opts.createId ?? defaultId;
  const usedIds = new Set<string>();
  const uniqueId = (prefix: string) => {
    let candidate = sanitizeNodeId(`${prefix}_${makeId().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12)}`);
    while (usedIds.has(candidate)) {
      candidate = sanitizeNodeId(`${prefix}_${makeId().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16)}`);
    }
    usedIds.add(candidate);
    return candidate;
  };

  const registerExisting = (nodes: readonly ResumeNode[]) => {
    for (const n of nodes) {
      usedIds.add(n.id);
      if (n.children?.length) registerExisting(n.children);
    }
  };

  const out: ResumeNode[] = [];
  const baseHeader = opts.baseDraft?.children.find((n) => n.type === "header");
  const identityFacts = selectedFacts.filter((f) => f.category.toLowerCase() === "identity");

  if (baseHeader) {
    const cloned = structuredClone(baseHeader);
    registerExisting([cloned]);
    out.push(cloned);
  } else if (identityFacts.length) {
    const [first, ...rest] = identityFacts;
    out.push({
      id: uniqueId("header"),
      type: "header",
      text: first.text,
      factId: first.id,
      grounding: [makeLink(first, origin)],
      children: rest.map((fact, idx) => ({
        id: uniqueId(idx === 0 ? "subtitle" : "contact"),
        type: idx === 0 ? "subtitle" : "contact",
        text: fact.text,
        factId: fact.id,
        grounding: [makeLink(fact, origin)],
      })),
    });
  } else {
    out.push({
      id: uniqueId("header"),
      type: "header",
      text: opts.baseDraft?.name ?? "Resume",
      children: [],
    });
  }

  const stories: KnowledgeFact[] = [];
  const roles: KnowledgeFact[] = [];
  const expBullets: KnowledgeFact[] = [];
  const skills: KnowledgeFact[] = [];
  const education: KnowledgeFact[] = [];
  const custom = new Map<string, KnowledgeFact[]>();

  for (const fact of selectedFacts) {
    const key = fact.category.trim().toLowerCase();
    if (key === "identity") continue;
    if (key === "stories" || key === "summary" || key === "profile") stories.push(fact);
    else if (key === "roles" || key === "experience") roles.push(fact);
    else if (key === "projects" || key === "metrics" || key === "achievements") expBullets.push(fact);
    else if (key === "skills") skills.push(fact);
    else if (key === "education") education.push(fact);
    else {
      const cat = fact.category.trim() || "Notes";
      const list = custom.get(cat);
      if (list) list.push(fact);
      else custom.set(cat, [fact]);
    }
  }

  if (stories.length) {
    out.push({
      id: uniqueId("sec_summary"),
      type: "section",
      text: "Summary",
      children: stories.map((fact) => ({
        id: uniqueId("p"),
        type: "paragraph",
        text: fact.text,
        factId: fact.id,
        grounding: [makeLink(fact, origin)],
      })),
    });
  }

  if (roles.length || expBullets.length) {
    const roleIds = new Set(roles.map((r) => r.id));
    const bulletsByRole = new Map<string, KnowledgeFact[]>();
    const looseBullets: KnowledgeFact[] = [];
    for (const bullet of expBullets) {
      const parentEdge = edges.find(
        (e) => e.type === "part_of" && e.from === bullet.id && roleIds.has(e.to),
      );
      if (parentEdge) {
        const list = bulletsByRole.get(parentEdge.to);
        if (list) list.push(bullet);
        else bulletsByRole.set(parentEdge.to, [bullet]);
      } else {
        looseBullets.push(bullet);
      }
    }

    const expChildren: ResumeNode[] = [];
    for (const role of roles) {
      const attached = bulletsByRole.get(role.id) ?? [];
      if (attached.length) {
        expChildren.push({
          id: uniqueId("exp"),
          type: "experience",
          text: role.text,
          factId: role.id,
          grounding: [makeLink(role, origin)],
          children: [
            {
              id: uniqueId("list"),
              type: "list",
              text: "",
              children: attached.map((fact) => ({
                id: uniqueId("b"),
                type: "bullet",
                text: fact.text,
                factId: fact.id,
                grounding: [makeLink(fact, origin)],
              })),
            },
          ],
        });
      } else {
        expChildren.push({
          id: uniqueId("exp"),
          type: "experience",
          text: role.text,
          factId: role.id,
          grounding: [makeLink(role, origin)],
          children: [],
        });
      }
    }

    if (looseBullets.length) {
      expChildren.push({
        id: uniqueId("exp"),
        type: "experience",
        text: roles.length ? "Additional highlights" : "Highlights",
        children: [
          {
            id: uniqueId("list"),
            type: "list",
            text: "",
            children: looseBullets.map((fact) => ({
              id: uniqueId("b"),
              type: "bullet",
              text: fact.text,
              factId: fact.id,
              grounding: [makeLink(fact, origin)],
            })),
          },
        ],
      });
    }

    out.push({
      id: uniqueId("sec_exp"),
      type: "section",
      kind: "experience",
      text: "Experience",
      children: expChildren,
    });
  }

  if (skills.length) {
    out.push({
      id: uniqueId("sec_skills"),
      type: "section",
      text: "Skills",
      children: skills.map((fact) => ({
        id: uniqueId("skill"),
        type: "paragraph",
        text: fact.text,
        factId: fact.id,
        grounding: [makeLink(fact, origin)],
      })),
    });
  }

  if (education.length) {
    out.push({
      id: uniqueId("sec_edu"),
      type: "section",
      text: "Education",
      children: education.map((fact) => ({
        id: uniqueId("edu"),
        type: "paragraph",
        text: fact.text,
        factId: fact.id,
        grounding: [makeLink(fact, origin)],
      })),
    });
  }

  for (const [category, items] of custom.entries()) {
    out.push({
      id: uniqueId("sec_cat"),
      type: "section",
      text: category,
      children: [
        {
          id: uniqueId("list"),
          type: "list",
          text: "",
          children: items.map((fact) => ({
            id: uniqueId("b"),
            type: "bullet",
            text: fact.text,
            factId: fact.id,
            grounding: [makeLink(fact, origin)],
          })),
        },
      ],
    });
  }

  return out;
}
