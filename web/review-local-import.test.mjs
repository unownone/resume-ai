import { test } from "node:test";
import assert from "node:assert/strict";
import {
  reviewResume,
  QUALITY_DIMENSIONS,
  MATCH_DIMENSIONS,
} from "../server/review-engine.ts";
import { validateLocalReviewImport } from "./review-local-import.ts";

const hash = "a".repeat(64);
const lensHash = "b".repeat(64);
const revision = {
  id: "draft:7",
  hash,
  blocks: [
    {
      id: "b1",
      section: "Experience",
      text: "Built a reporting tool for a small team.",
      visible: true,
    },
  ],
};
const span = { blockId: "b1", start: 0, end: 5, quote: "Built" };
const job = {
  hash: lensHash,
  criteria: [
    {
      id: "criterion-1",
      text: "Build reporting workflows",
      dimension: "core_responsibilities",
    },
  ],
};
function judge() {
  return {
    evaluateQuality: async () => ({
      providerId: "local-byok:jev",
      modelId: "system-one-synthetic",
      quality: QUALITY_DIMENSIONS.map(({ id }) => ({
        id,
        rating: 3,
        evidence: [span],
      })),
    }),
    evaluateMatch: async () => ({
      providerId: "local-byok:jev",
      modelId: "system-one-synthetic",
      match: [{ id: "criterion-1", rating: 3, evidence: [span] }],
    }),
  };
}
const generalResult = await reviewResume({ revision }, judge());
const jobResult = await reviewResume({ revision, job }, judge());
const generalTarget = { revisionId: revision.id, revisionHash: hash };
const jobTarget = { ...generalTarget, jdLensHash: lensHash };

test("imports engine-generated general local BYOK result with exact provenance", () => {
  const imported = validateLocalReviewImport(
    generalResult,
    generalTarget,
    1234,
  );
  assert.equal(imported.result.quality.score, generalResult.quality.score);
  assert.equal(imported.result.match, null);
  assert.deepEqual(imported.provenance, {
    source: "local-byok",
    providerId: "local-byok:jev",
    modelId: "system-one-synthetic",
    importedAt: 1234,
  });
});

test("imports engine-generated local BYOK result bound to its JD lens", () => {
  const imported = validateLocalReviewImport(jobResult, jobTarget, 2345);
  assert.equal(imported.result.match?.score, jobResult.match.score);
  assert.equal(imported.result.jdLensHash, lensHash);
  assert.deepEqual(
    imported.result.match?.dimensions.map(({ id, weight }) => ({ id, weight })),
    MATCH_DIMENSIONS,
  );
});

test("rejects other provider modes, incomplete results and unexpected fields", () => {
  for (const change of [
    { providerId: "jev" },
    { providerId: "fixture" },
    { status: "incomplete" },
    { secret: "must-not-be-carried" },
  ])
    assert.throws(() =>
      validateLocalReviewImport({ ...generalResult, ...change }, generalTarget),
    );
});

test("rejects stale revision or lens and any artifact-integrity claim", () => {
  assert.throws(
    () =>
      validateLocalReviewImport(generalResult, {
        ...generalTarget,
        revisionHash: "c".repeat(64),
      }),
    /source changed/u,
  );
  assert.throws(
    () =>
      validateLocalReviewImport(jobResult, {
        ...jobTarget,
        jdLensHash: "d".repeat(64),
      }),
    /source changed/u,
  );
  assert.throws(() =>
    validateLocalReviewImport(
      {
        ...generalResult,
        artifactIntegrity: {
          ...generalResult.artifactIntegrity,
          status: "pass",
        },
      },
      generalTarget,
    ),
  );
});

test("requires all official dimension IDs and weights and rejects incomplete scores", () => {
  const missingDimension = {
    ...generalResult,
    quality: {
      ...generalResult.quality,
      dimensions: generalResult.quality.dimensions.slice(1),
    },
  };
  const changedWeight = {
    ...generalResult,
    quality: {
      ...generalResult.quality,
      dimensions: generalResult.quality.dimensions.map((dimension, index) =>
        index === 0 ? { ...dimension, weight: 34 } : dimension,
      ),
    },
  };
  const nullScore = {
    ...generalResult,
    quality: { ...generalResult.quality, score: null },
  };
  for (const result of [missingDimension, changedWeight, nullScore])
    assert.throws(() => validateLocalReviewImport(result, generalTarget));
});

test("requires a match summary exactly when a lens hash is present", () => {
  assert.throws(() =>
    validateLocalReviewImport(
      { ...generalResult, jdLensHash: lensHash },
      { ...generalTarget, jdLensHash: lensHash },
    ),
  );
  assert.throws(() =>
    validateLocalReviewImport(
      { ...jobResult, jdLensHash: undefined },
      generalTarget,
    ),
  );
});

test("rejects malformed spans and quote lengths that do not match UTF-16 offsets", () => {
  const malformed = {
    ...generalResult,
    quality: {
      ...generalResult.quality,
      dimensions: generalResult.quality.dimensions.map((dimension, index) =>
        index === 0
          ? {
              ...dimension,
              evidence: [{ blockId: "b1", start: 0, end: 4, quote: "Built" }],
            }
          : dimension,
      ),
    },
  };
  assert.throws(() => validateLocalReviewImport(malformed, generalTarget));
});
