/** Portable, deterministic Resume AI v2 review core. It has no provider or storage dependency. */
import { z } from "zod";
import scoringContract from "./review-engine/contract.json" with { type: "json" };

export const RUBRIC_VERSION = "2.0.0-draft" as const;
export const PARSER_VERSION = "editor-tree/1" as const;

export type EvidenceState =
  | "not_applicable"
  | "not_evidenced"
  | "demonstrated_below_minimum"
  | "ambiguous"
  | "contradictory"
  | "input_incomplete"
  | "provider_failed";
export type CriticalStatus = "clear" | "gap" | "unresolved" | "not_evaluable" | "none_declared";
export type ArtifactStatus = "pass" | "warn" | "fail" | "unverified";

export interface VisibleBlock {
  id: string;
  section: string;
  text: string;
  /** Must be true only for text actually present in the authorized visible editor revision. */
  visible: true;
}
export interface FrozenCriterion {
  id: string;
  text: string;
  dimension: "mandatory_requirements" | "core_responsibilities" | "level_and_scope_alignment" | "preferred_differentiators";
  importance?: number;
  mandatory?: boolean;
  /** Minimum rating; default 3 for non-categorical mandatory criteria. */
  threshold?: number;
  categoricalCredential?: boolean;
}
export interface ReviewInput {
  revision: { id: string; hash: string; blocks: VisibleBlock[] };
  /** A frozen, owner-selected JD lens. Omit for JD-independent quality review. */
  job?: { hash: string; criteria: FrozenCriterion[] };
}
export interface EvidenceSpan { blockId: string; start: number; end: number; quote: string }
export interface CriterionAssessment {
  id: string;
  /** Omit for an ordinary, supported anchored rating. */
  state?: EvidenceState;
  /** Integer anchor 0..4; required except not_applicable/input_incomplete/provider_failed. */
  rating?: number;
  /** For ambiguous evidence, the supported floor and upper bound. */
  upperRating?: number;
  evidence: EvidenceSpan[];
  rationale?: string;
}
export interface JudgeRequest {
  rubricVersion: typeof RUBRIC_VERSION;
  revision: ReviewInput["revision"];
  dimensions: readonly { id: string; weight: number; anchors: Readonly<Record<number, string>> }[];
}
export interface MatchJudgeRequest {
  rubricVersion: typeof RUBRIC_VERSION;
  revision: ReviewInput["revision"];
  job: NonNullable<ReviewInput["job"]>;
  dimensions: readonly { id: string; weight: number; anchors: Readonly<Record<number, string>> }[];
}
export interface QualityJudgeResponse {
  quality: CriterionAssessment[];
  providerId: string;
  modelId: string;
}
export interface MatchJudgeResponse { match: CriterionAssessment[]; providerId: string; modelId: string }
export interface CriterionJudge {
  /** Quality is deliberately JD-independent. */
  evaluateQuality(request: JudgeRequest): Promise<QualityJudgeResponse>;
  /** Called only for a separately frozen user-selected JD lens. */
  evaluateMatch?(request: MatchJudgeRequest): Promise<MatchJudgeResponse>;
}
export interface QualityDimension {
  id: "evidence_and_outcomes" | "clarity_and_prioritization" | "structure_and_coherence" | "internal_consistency_and_completeness";
  weight: number;
}
export const QUALITY_DIMENSIONS: readonly QualityDimension[] = [
  { id: "evidence_and_outcomes", weight: 35 },
  { id: "clarity_and_prioritization", weight: 25 },
  { id: "structure_and_coherence", weight: 20 },
  { id: "internal_consistency_and_completeness", weight: 20 },
];
export const MATCH_DIMENSIONS = [
  { id: "mandatory_requirements", weight: 45 },
  { id: "core_responsibilities", weight: 25 },
  { id: "level_and_scope_alignment", weight: 20 },
  { id: "preferred_differentiators", weight: 10 },
] as const;
type ContractDimension = { id: string; weight: number; anchors?: Record<number, string>; item_anchors?: Record<number, string> };
const contractQuality = scoringContract.resume_quality.dimensions as ContractDimension[];
const contractMatch = scoringContract.job_match.dimensions as ContractDimension[];
export const QUALITY_ANCHORS = Object.fromEntries(contractQuality.filter(d => d.anchors).map(d => [d.id, d.anchors])) as Record<QualityDimension["id"], Readonly<Record<number, string>>>;
export const MATCH_ANCHORS = Object.fromEntries(contractMatch.map(d => [d.id, d.item_anchors ?? d.anchors ?? {}])) as Record<(typeof MATCH_DIMENSIONS)[number]["id"], Readonly<Record<number, string>>>;

export interface DimensionResult {
  id: string;
  weight: number;
  state: EvidenceState | "complete";
  rating?: number;
  score?: number;
  interval?: { low: number; high: number };
  evidence: EvidenceSpan[];
  assessments?: Array<CriterionAssessment & { dimension: string; weight: number }>;
}
export interface ReviewResult {
  rubricVersion: typeof RUBRIC_VERSION;
  parserVersion: typeof PARSER_VERSION;
  revisionId: string;
  resumeRevisionHash: string;
  jdLensHash?: string;
  providerId: string;
  modelId: string;
  status: "complete" | "incomplete" | "provider_failed";
  quality: ScoreSummary;
  match: ScoreSummary | null;
  criticalRequirementStatus: CriticalStatus;
  unresolvedMandatoryIds: string[];
  /** v1 evaluates only the editor tree and never infers export health. */
  artifactIntegrity: { status: ArtifactStatus; format: null; digest: null; tested: "editor_revision_only" };
  editorChecks: Array<{ code: string; severity: "info" | "warning"; blockId?: string }>;
}

const allowedStates = new Set<EvidenceState>([
  "not_applicable", "not_evidenced", "demonstrated_below_minimum", "ambiguous",
  "contradictory", "input_incomplete", "provider_failed",
]);
function assertInput(input: ReviewInput): void {
  if (!input || !input.revision || typeof input.revision.id !== "string" || !input.revision.id ||
      typeof input.revision.hash !== "string" || !input.revision.hash || !Array.isArray(input.revision.blocks) || !input.revision.blocks.length) {
    throw new Error("invalid_revision");
  }
  const ids = new Set<string>();
  for (const block of input.revision.blocks) {
    if (!block || typeof block.id !== "string" || !block.id || ids.has(block.id) ||
        typeof block.section !== "string" || typeof block.text !== "string" || block.visible !== true) {
      throw new Error("invalid_visible_revision");
    }
    ids.add(block.id);
  }
  if (input.job) {
    if (typeof input.job.hash !== "string" || !input.job.hash || !Array.isArray(input.job.criteria) || !input.job.criteria.length || input.job.criteria.length > 100) throw new Error("invalid_frozen_job");
    const cids = new Set<string>();
    for (const c of input.job.criteria) {
      if (!c || (c.threshold !== undefined && (!Number.isInteger(c.threshold) || c.threshold < 1 || c.threshold > 4)) || !c.id || cids.has(c.id) || !c.text || !MATCH_DIMENSIONS.some(d => d.id === c.dimension) ||
          (c.importance !== undefined && (!Number.isFinite(c.importance) || c.importance <= 0 || c.importance > 1000000))) throw new Error("invalid_job_criterion");
      cids.add(c.id);
    }
  }
}

const answerSchema = z.strictObject({
  id: z.string().min(1).max(100),
  state: z.string().optional(),
  rating: z.number().optional(),
  upperRating: z.number().optional(),
  rationale: z.string().trim().min(1).max(2000).optional(),
  evidence: z.array(z.strictObject({
    blockId: z.string().min(1).max(120), start: z.number(), end: z.number(),
    quote: z.string().min(1).max(10000),
  })).max(32),
});

function verifyAssessments(expected: string[], answers: CriterionAssessment[], blocks: VisibleBlock[]): Map<string, CriterionAssessment> {
  const parsed = z.array(answerSchema).length(expected.length).safeParse(answers);
  if (!parsed.success) throw new Error("provider_failed");
  answers = parsed.data as CriterionAssessment[];
  const byId = new Map<string, CriterionAssessment>();
  const blockById = new Map(blocks.map(b => [b.id, b]));
  for (const a of answers) {
    if (!a || typeof a.id !== "string" || byId.has(a.id) || (a.state !== undefined && !allowedStates.has(a.state)) || !Array.isArray(a.evidence)) throw new Error("provider_failed");
    if (a.state === "not_applicable" || a.state === "input_incomplete" || a.state === "provider_failed") {
      if (a.rating !== undefined) throw new Error("provider_failed");
    } else if (!Number.isInteger(a.rating) || a.rating! < 0 || a.rating! > 4) throw new Error("provider_failed");
    if (a.state !== "ambiguous" && a.upperRating !== undefined) throw new Error("provider_failed");
    if (a.state === "not_applicable" && !a.rationale) throw new Error("provider_failed");
    if (a.state === "demonstrated_below_minimum" && !a.evidence.length) throw new Error("provider_failed");
    if (a.state === "not_evidenced" && (a.rating !== 0 || a.evidence.length)) throw new Error("provider_failed");
    if (a.state === "demonstrated_below_minimum" && a.rating! > 2) throw new Error("provider_failed");
    if (a.state === "ambiguous" && (!Number.isInteger(a.upperRating) || a.upperRating! < a.rating! || a.upperRating! > 4)) throw new Error("provider_failed");
    if (a.rating !== undefined && a.rating > 0 && a.evidence.length === 0) throw new Error("provider_failed");
    for (const span of a.evidence) {
      const b = blockById.get(span.blockId);
      if (!b || !Number.isInteger(span.start) || !Number.isInteger(span.end) || span.start < 0 || span.end <= span.start ||
          span.end > b.text.length || b.text.slice(span.start, span.end) !== span.quote || !span.quote) throw new Error("provider_failed");
    }
    byId.set(a.id, a);
  }
  if (byId.size !== expected.length || expected.some(id => !byId.has(id))) throw new Error("provider_failed");
  return byId;
}

/** Half-to-even rounding, applied only to the final displayed whole-point score. */
export function roundHalfToEven(value: number): number {
  const floor = Math.floor(value); const fraction = value - floor;
  if (Math.abs(fraction - 0.5) < 1e-10) return floor % 2 === 0 ? floor : floor + 1;
  return Math.round(value);
}
function calculate(dimensions: DimensionResult[]): number | null {
  const applicable = dimensions.filter(d => d.state !== "not_applicable");
  if (applicable.some(d => d.rating === undefined)) return null;
  const weight = applicable.reduce((sum, d) => sum + d.weight, 0);
  if (!weight) return null;
  return roundHalfToEven(applicable.reduce((sum, d) => sum + d.weight * d.rating! * 25, 0) / weight);
}
interface ScoreSummary {
  score: number | null;
  dimensions: DimensionResult[];
  weightedProcessCoverage: number | null;
  supportedEvidenceCoverage: number | null;
  ambiguityInterval: { low: number; high: number } | null;
  // No calibrated distributions are available for choice-only judges.
  perDimensionEntropyAndVariance: null;
}

function summarize(score: number | null, dimensions: DimensionResult[]): ScoreSummary {
  const applicable = dimensions.filter(d => d.state !== "not_applicable");
  const total = applicable.reduce((sum, d) => sum + d.weight, 0);
  function coverage(predicate: (a: CriterionAssessment) => boolean) {
    if (!total) return null;
    return applicable.reduce((sum, d) => {
      const items = (d.assessments ?? []).filter(a => a.state !== "not_applicable");
      const weight = items.reduce((v, a) => v + a.weight, 0);
      const covered = items.reduce((v, a) => v + (predicate(a) ? a.weight : 0), 0);
      return sum + (weight ? d.weight * covered / weight : 0);
    }, 0) / total;
  }
  const high = () => roundHalfToEven(applicable.reduce((sum, d) =>
    sum + d.weight * (d.interval?.high ?? d.score!), 0) / total);
  return { score, dimensions,
    weightedProcessCoverage: coverage(a => a.state !== "input_incomplete" && a.state !== "provider_failed"),
    supportedEvidenceCoverage: coverage(a => !!a.evidence.length && a.state !== "contradictory" && a.rating !== undefined),
    ambiguityInterval: score === null ? null : { low: score, high: high() },
    perDimensionEntropyAndVariance: null,
  };
}

function resultFor(id: string, weight: number, a: CriterionAssessment): DimensionResult {
  const result: DimensionResult = { id, weight, state: a.state ?? "complete", evidence: a.evidence,
    assessments: [{ ...a, dimension: id, weight: 1 }] };
  if (a.state === "contradictory") return result;
  if (a.rating !== undefined) {
    result.rating = a.rating;
    result.score = 25 * a.rating;
    if (a.state === "ambiguous") result.interval = { low: 25 * a.rating, high: 25 * a.upperRating! };
  }
  return result;
}
function editorChecks(blocks: VisibleBlock[]): ReviewResult["editorChecks"] {
  const checks: ReviewResult["editorChecks"] = [];
  if (!blocks.length) checks.push({ code: "empty_visible_revision", severity: "warning" });
  const seen = new Set<string>();
  for (const b of blocks) {
    if (!b.text.trim()) checks.push({ code: "empty_visible_block", severity: "warning", blockId: b.id });
    const key = b.text.trim().replace(/\s+/g, " ").toLocaleLowerCase();
    if (key && seen.has(key)) checks.push({ code: "duplicate_visible_text", severity: "info", blockId: b.id });
    if (key) seen.add(key);
    if (/\b(?:19|20)\d{2}\b/.test(b.text)) checks.push({ code: "date_like_text_requires_contextual_review", severity: "info", blockId: b.id });
  }
  return checks;
}
function immutable<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) immutable(child);
  }
  return value;
}
function snapshot(value: unknown): string { return JSON.stringify(value); }

/**
 * Evaluates one exact authorized editor revision. Judge output is untrusted: all IDs, anchors,
 * evidence spans and completeness are checked before any score is returned. Throws fail-closed.
 */
export async function reviewResume(input: ReviewInput, judge: CriterionJudge): Promise<ReviewResult> {
  assertInput(input);
  if (!judge || typeof judge.evaluateQuality !== "function") throw new Error("provider_failed");
  const originalInput = snapshot(input);
  let response: QualityJudgeResponse;
  try {
    response = await judge.evaluateQuality(immutable({ rubricVersion: RUBRIC_VERSION, revision: structuredClone(input.revision),
      dimensions: QUALITY_DIMENSIONS.map(d => ({ ...d, anchors: QUALITY_ANCHORS[d.id] })) }));
  } catch { throw new Error("provider_failed"); }
  if (snapshot(input) !== originalInput) throw new Error("provider_failed");
  if (!response || typeof response.providerId !== "string" || !response.providerId || typeof response.modelId !== "string" || !response.modelId) throw new Error("provider_failed");
  const qualityMap = verifyAssessments(QUALITY_DIMENSIONS.map(d => d.id), response.quality, input.revision.blocks);
  if (response.quality.some(a => a.state === "not_applicable")) throw new Error("provider_failed");
  const qualityDimensions = QUALITY_DIMENSIONS.map(d => resultFor(d.id, d.weight, qualityMap.get(d.id)!));
  let matchDimensions: DimensionResult[] = [];
  let criticalRequirementStatus: CriticalStatus = "none_declared";
  const unresolvedMandatoryIds: string[] = [];
  if (input.job) {
    if (typeof judge.evaluateMatch !== "function") throw new Error("provider_failed");
    let matchResponse: MatchJudgeResponse;
    try {
      matchResponse = await judge.evaluateMatch(immutable({ rubricVersion: RUBRIC_VERSION, revision: structuredClone(input.revision),
        job: structuredClone(input.job), dimensions: MATCH_DIMENSIONS.map(d => ({ ...d, anchors: MATCH_ANCHORS[d.id] })) }));
    } catch { throw new Error("provider_failed"); }
    if (snapshot(input) !== originalInput) throw new Error("provider_failed");
    if (!matchResponse || typeof matchResponse.providerId !== "string" || !matchResponse.providerId || typeof matchResponse.modelId !== "string" || !matchResponse.modelId ||
        matchResponse.providerId !== response.providerId || matchResponse.modelId !== response.modelId) throw new Error("provider_failed");
    const criteria = input.job.criteria;
    const matchMap = verifyAssessments(criteria.map(c => c.id), matchResponse.match, input.revision.blocks);
    for (const c of criteria) if ((c.dimension === "mandatory_requirements" || c.mandatory) && matchMap.get(c.id)!.state === "not_applicable") throw new Error("provider_failed");
    const evaluated: DimensionResult[] = MATCH_DIMENSIONS.map(d => {
      const items = criteria.filter(c => c.dimension === d.id);
      if (!items.length) return { id: d.id, weight: d.weight, state: "not_applicable" as const, evidence: [] };
      const itemResults = items.map(c => ({ c, a: matchMap.get(c.id)! }));
      if (itemResults.some(({ a }) => a.state === "input_incomplete" || a.state === "provider_failed")) return { id: d.id, weight: d.weight, state: itemResults.some(({ a }) => a.state === "provider_failed") ? "provider_failed" as const : "input_incomplete" as const, evidence: itemResults.flatMap(({ a }) => a.evidence) };
      const applicable = itemResults.filter(({ a }) => a.state !== "not_applicable");
      if (!applicable.length) return { id: d.id, weight: d.weight, state: "not_applicable" as const, evidence: [] };
      if (applicable.some(({ a }) => a.state === "contradictory"))
        return { id: d.id, weight: d.weight, state: "contradictory" as const, evidence: applicable.flatMap(({ a }) => a.evidence),
          assessments: itemResults.map(({ c, a }) => ({ ...a, dimension: c.dimension, weight: c.importance ?? 1 })) };
      const total = applicable.reduce((s, { c }) => s + (c.importance ?? 1), 0);
      const low = applicable.reduce((s, { c, a }) => s + (c.importance ?? 1) * a.rating!, 0) / total;
      const high = applicable.reduce((s, { c, a }) => s + (c.importance ?? 1) * (a.state === "ambiguous" ? a.upperRating! : a.rating!), 0) / total;
      const evidence = applicable.flatMap(({ a }) => a.evidence);
      return { id: d.id, weight: d.weight, state: applicable.some(({ a }) => a.state === "ambiguous" || a.state === "contradictory" || a.state === "not_evidenced") ? "ambiguous" as const : "complete" as const,
        rating: low, score: 25 * low, ...(high !== low ? { interval: { low: 25 * low, high: 25 * high } } : {}), evidence,
        assessments: itemResults.map(({ c, a }) => ({ ...a, dimension: c.dimension, weight: c.importance ?? 1 })) };
    });
    // retain raw weighted dimension ratings; round only the final overall score
    matchDimensions = evaluated.map(d => ({
      ...d, assessments: criteria.filter(c => c.dimension === d.id).map(c => ({
        ...matchMap.get(c.id)!, dimension: c.dimension, weight: c.importance ?? 1,
      })),
    }));
    const mandatory = criteria.filter(c => c.dimension === "mandatory_requirements" || c.mandatory);
    if (mandatory.length) {
      let confirmedGap = false;
      for (const c of mandatory) {
        const a = matchMap.get(c.id)!;
        const threshold = c.categoricalCredential ? 4 : (c.threshold ?? 3);
        if (a.state === "demonstrated_below_minimum") confirmedGap = true;
        if (a.state === "not_evidenced" || a.state === "ambiguous" || a.state === "contradictory" ||
            (a.state === undefined && a.rating !== undefined && a.rating < threshold)) unresolvedMandatoryIds.push(c.id);
        if (a.state === "provider_failed" || a.state === "input_incomplete") unresolvedMandatoryIds.push(c.id);
      }
      criticalRequirementStatus = confirmedGap ? "gap" : unresolvedMandatoryIds.length ?
        (unresolvedMandatoryIds.some(id => { const s = matchMap.get(id)!.state; return s === "provider_failed" || s === "input_incomplete"; }) ? "not_evaluable" : "unresolved") : "clear";
    }
  }
  const qualityScore = calculate(qualityDimensions);
  const matchScore = matchDimensions.length ? calculate(matchDimensions) : null;
  const status = qualityScore === null || (input.job && matchScore === null) ? "incomplete" : "complete";
  return {
    rubricVersion: RUBRIC_VERSION, parserVersion: PARSER_VERSION, revisionId: input.revision.id,
    resumeRevisionHash: input.revision.hash, ...(input.job ? { jdLensHash: input.job.hash } : {}),
    providerId: response.providerId, modelId: response.modelId, status,
    quality: summarize(qualityScore, qualityDimensions),
    match: input.job ? summarize(matchScore, matchDimensions) : null,
    criticalRequirementStatus, unresolvedMandatoryIds,
    artifactIntegrity: { status: "unverified", format: null, digest: null, tested: "editor_revision_only" },
    editorChecks: editorChecks(input.revision.blocks),
  };
}
