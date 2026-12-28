import { z } from "zod";
import {
  RUBRIC_VERSION,
  PARSER_VERSION,
  QUALITY_DIMENSIONS,
  MATCH_DIMENSIONS,
  type ReviewResult,
} from "../server/review-engine.ts";

const short = z.string().min(1).max(200);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const score = z.number().finite().min(0).max(100);
const evidence = z
  .strictObject({
    blockId: short,
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
    quote: z.string().min(1).max(10000),
  })
  .refine((x) => x.end > x.start && x.end - x.start === x.quote.length);
const assessment = z.strictObject({
  id: short,
  state: z
    .enum([
      "not_applicable",
      "not_evidenced",
      "demonstrated_below_minimum",
      "ambiguous",
      "contradictory",
      "input_incomplete",
      "provider_failed",
    ])
    .optional(),
  rating: z.number().finite().min(0).max(4).optional(),
  upperRating: z.number().finite().min(0).max(4).optional(),
  evidence: z.array(evidence).max(32),
  rationale: z.string().max(2000).optional(),
  dimension: short.optional(),
  weight: z.number().finite().positive().optional(),
});
const dimension = z.strictObject({
  id: short,
  weight: z.number().finite().positive(),
  state: z.enum([
    "not_applicable",
    "not_evidenced",
    "demonstrated_below_minimum",
    "ambiguous",
    "contradictory",
    "input_incomplete",
    "provider_failed",
    "complete",
  ]),
  rating: z.number().finite().min(0).max(4).optional(),
  score: score.optional(),
  interval: z.strictObject({ low: score, high: score }).optional(),
  evidence: z.array(evidence).max(256),
  assessments: z.array(assessment).max(100).optional(),
});
const summary = z.strictObject({
  score: score.nullable(),
  dimensions: z.array(dimension).max(16),
  weightedProcessCoverage: z.number().finite().min(0).max(1).nullable(),
  supportedEvidenceCoverage: z.number().finite().min(0).max(1).nullable(),
  ambiguityInterval: z.strictObject({ low: score, high: score }).nullable(),
  perDimensionEntropyAndVariance: z.null(),
});
const resultSchema = z.strictObject({
  rubricVersion: z.literal(RUBRIC_VERSION),
  parserVersion: z.literal(PARSER_VERSION),
  revisionId: short,
  resumeRevisionHash: digest,
  jdLensHash: digest.optional(),
  providerId: z.literal("local-byok:jev"),
  modelId: z.string().regex(/^[\w.-]{1,80}$/u),
  status: z.literal("complete"),
  quality: summary,
  match: summary.nullable(),
  criticalRequirementStatus: z.enum([
    "clear",
    "gap",
    "unresolved",
    "not_evaluable",
    "none_declared",
  ]),
  unresolvedMandatoryIds: z.array(short).max(100),
  artifactIntegrity: z.strictObject({
    status: z.literal("unverified"),
    format: z.null(),
    digest: z.null(),
    tested: z.literal("editor_revision_only"),
  }),
  editorChecks: z
    .array(
      z.strictObject({
        code: short,
        severity: z.enum(["info", "warning"]),
        blockId: short.optional(),
      }),
    )
    .max(512),
});

export interface LocalReviewImportTarget {
  revisionId: string;
  revisionHash: string;
  jdLensHash?: string;
}
export interface LocalReviewImport {
  result: ReviewResult;
  provenance: {
    source: "local-byok";
    providerId: "local-byok:jev";
    modelId: string;
    importedAt: number;
  };
}

/** Pure import gate. It neither recalculates scores nor persists or retargets
 * the result. Caller still needs explicit owner-authorized save and CAS. */
export function validateLocalReviewImport(
  value: unknown,
  target: LocalReviewImportTarget,
  importedAt = Date.now(),
): LocalReviewImport {
  const result = resultSchema.parse(value);
  const exactDimensions = (
    actual: Array<{ id: string; weight: number }>,
    expected: ReadonlyArray<{ id: string; weight: number }>,
  ) =>
    actual.length === expected.length &&
    actual.every(
      (dimension, index) =>
        dimension.id === expected[index]?.id &&
        dimension.weight === expected[index]?.weight,
    );
  if (
    result.status !== "complete" ||
    result.quality.score === null ||
    !exactDimensions(result.quality.dimensions, QUALITY_DIMENSIONS) ||
    (result.match !== null &&
      (result.match.score === null ||
        !exactDimensions(result.match.dimensions, MATCH_DIMENSIONS))) ||
    (result.match !== null) !== (result.jdLensHash !== undefined)
  ) {
    throw new Error("Review result does not match the complete v2 rubric.");
  }
  if (
    result.revisionId !== target.revisionId ||
    result.resumeRevisionHash !== target.revisionHash ||
    (result.jdLensHash ?? undefined) !== (target.jdLensHash ?? undefined)
  )
    throw new Error("Review source changed; create a new local review.");
  if (!Number.isSafeInteger(importedAt) || importedAt <= 0)
    throw new TypeError("Invalid import timestamp.");
  return {
    result: result as ReviewResult,
    provenance: {
      source: "local-byok",
      providerId: "local-byok:jev",
      modelId: result.modelId,
      importedAt,
    },
  };
}
