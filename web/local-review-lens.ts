import type { ReviewResult } from "../server/review-engine.ts";
import {
  reviewDimensions,
  reviewLensHash,
  type ReviewDimension,
  type ReviewLens,
} from "./hosted-review-api.ts";

const dims = Object.keys(reviewDimensions) as ReviewDimension[];
const qualityIds = [
  "evidence_and_outcomes",
  "clarity_and_prioritization",
  "structure_and_coherence",
  "internal_consistency_and_completeness",
];
function fail(): never {
  throw Error("INVALID_LENS_BINDING");
}
const exactKeys = (value: object, allowed: string[], required: string[]) =>
  Object.keys(value).every((k) => allowed.includes(k)) &&
  required.every((k) => Object.hasOwn(value, k));

/** Verify that a local BYOK result belongs to this independently confirmed JD lens. */
export async function validateLocalLens(
  result: ReviewResult,
  lens: ReviewLens,
): Promise<void> {
  if (
    !lens ||
    !exactKeys(
      lens,
      ["confirmed", "text", "criteria"],
      ["confirmed", "text", "criteria"],
    ) ||
    lens.confirmed !== true ||
    typeof lens.text !== "string" ||
    !lens.text.trim() ||
    lens.text.length > 50000 ||
    !lens.text.isWellFormed() ||
    !Array.isArray(lens.criteria) ||
    lens.criteria.length < 1 ||
    lens.criteria.length > 100 ||
    !result ||
    result.status !== "complete" ||
    !result.match ||
    !result.jdLensHash ||
    typeof result.revisionId !== "string" ||
    result.revisionId.length === 0 ||
    !/^[a-f0-9]{64}$/u.test(result.resumeRevisionHash)
  )
    fail();
  const ids = new Set<string>(),
    phrases = new Set<string>();
  let lastEnd = 0;
  for (const c of [...lens.criteria].sort((a, b) => a.start - b.start)) {
    if (
      !c ||
      !exactKeys(
        c,
        ["id", "start", "end", "dimension", "categoricalCredential"],
        ["id", "start", "end", "dimension"],
      ) ||
      typeof c.id !== "string" ||
      !/^[\w-]{1,100}$/u.test(c.id) ||
      ids.has(c.id) ||
      !Number.isSafeInteger(c.start) ||
      !Number.isSafeInteger(c.end) ||
      c.start < lastEnd ||
      c.end <= c.start ||
      c.end > lens.text.length ||
      !dims.includes(c.dimension) ||
      (c.categoricalCredential !== undefined &&
        typeof c.categoricalCredential !== "boolean")
    )
      fail();
    const quote = lens.text.slice(c.start, c.end);
    const normalized = quote
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+/gu, " ")
      .trim();
    if (!normalized || !quote.isWellFormed() || phrases.has(normalized)) fail();
    ids.add(c.id);
    phrases.add(normalized);
    lastEnd = c.end;
  }
  if ((await reviewLensHash(lens)) !== result.jdLensHash) fail();
  if (
    result.quality.dimensions.length !== qualityIds.length ||
    qualityIds.some((id, i) => result.quality.dimensions[i]?.id !== id)
  )
    fail();
  for (const dimension of result.quality.dimensions) {
    const assessments = dimension.assessments ?? [];
    if (
      assessments.length !== 1 ||
      assessments[0].id !== dimension.id ||
      assessments[0].dimension !== dimension.id ||
      assessments[0].weight !== 1
    )
      fail();
  }
  if (
    result.match.dimensions.length !== dims.length ||
    dims.some((id, i) => result.match!.dimensions[i]?.id !== id)
  )
    fail();
  const seen = new Set<string>();
  for (const dimension of result.match.dimensions) {
    for (const assessment of dimension.assessments ?? []) {
      const criterion = lens.criteria.find((c) => c.id === assessment.id);
      if (
        !criterion ||
        seen.has(assessment.id) ||
        criterion.dimension !== dimension.id ||
        assessment.dimension !== criterion.dimension ||
        assessment.weight !== 1
      )
        fail();
      seen.add(assessment.id);
    }
  }
  if (seen.size !== ids.size || [...ids].some((id) => !seen.has(id))) fail();
  const mandatory = new Set(
    lens.criteria
      .filter((c) => c.dimension === "mandatory_requirements")
      .map((c) => c.id),
  );
  if (
    new Set(result.unresolvedMandatoryIds).size !==
      result.unresolvedMandatoryIds.length ||
    result.unresolvedMandatoryIds.some((id) => !mandatory.has(id))
  )
    fail();
}
