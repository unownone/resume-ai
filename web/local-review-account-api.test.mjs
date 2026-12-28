import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewResume, QUALITY_DIMENSIONS } from "../server/review-engine.ts";
import { reviewLensHash } from "./hosted-review-api.ts";
import {
  saveLocalReview,
  validateLocalLens,
} from "./local-review-account-api.ts";

const revision = {
  id: "draft:7",
  hash: "a".repeat(64),
  blocks: [
    {
      id: "b1",
      section: "Experience",
      text: "Built reporting workflows with SQL.",
      visible: true,
    },
  ],
};
const jd = "Requirements: SQL\nResponsibilities: reporting workflows";
const lens = {
  confirmed: true,
  text: jd,
  criteria: [
    {
      id: "criterion-1",
      start: 13,
      end: 16,
      dimension: "mandatory_requirements",
    },
    {
      id: "criterion-2",
      start: 34,
      end: 53,
      dimension: "core_responsibilities",
    },
  ],
};
const span = { blockId: "b1", start: 0, end: 5, quote: "Built" };
const judge = {
  evaluateQuality: async () => ({
    providerId: "local-byok:jev",
    modelId: "system-one-synthetic",
    quality: QUALITY_DIMENSIONS.map((d) => ({
      id: d.id,
      rating: 3,
      evidence: [span],
    })),
  }),
  evaluateMatch: async () => ({
    providerId: "local-byok:jev",
    modelId: "system-one-synthetic",
    match: lens.criteria.map((c) => ({
      id: c.id,
      rating: 3,
      evidence: [span],
    })),
  }),
};
const result = await reviewResume(
  {
    revision,
    job: {
      hash: await reviewLensHash(lens),
      criteria: lens.criteria.map((c) => ({
        id: c.id,
        text: jd.slice(c.start, c.end),
        dimension: c.dimension,
        mandatory: c.dimension === "mandatory_requirements",
      })),
    },
  },
  judge,
);
const target = { id: "draft", revision: 7 };
const receipt = {
  saved: true,
  replayed: false,
  record: {
    id: "lr_00000000-0000-4000-8000-000000000001",
    draftId: "draft",
    revision: 7,
    revisionHash: revision.hash,
    lensHash: result.jdLensHash,
    source: "local-byok",
    trust: "self-reported",
    providerId: result.providerId,
    modelId: result.modelId,
    rubricVersion: result.rubricVersion,
    parserVersion: result.parserVersion,
    createdAt: 1,
    qualityScore: result.quality.score,
    matchScore: result.match.score,
  },
};

test("validates and explicitly saves a synthetic engine result against confirmed lens", async () => {
  await validateLocalLens(result, lens);
  let sent;
  const saved = await saveLocalReview(
    async (path, body) => {
      sent = { path, body };
      return receipt;
    },
    target,
    result,
    lens,
  );
  assert.equal(saved.lensHash, result.jdLensHash);
  assert.equal(sent.path, "local/import");
  assert.equal(sent.body.confirmedLens, lens);
});

test("rejects missing, changed, overlapping, duplicate, and misdimensioned lens before transport", async () => {
  let calls = 0;
  const transport = async () => {
    calls++;
    return receipt;
  };
  await assert.rejects(saveLocalReview(transport, target, result));
  for (const invalid of [
    { ...lens, text: jd + "!" },
    {
      ...lens,
      criteria: [lens.criteria[0], { ...lens.criteria[1], start: 15 }],
    },
    {
      ...lens,
      criteria: [
        lens.criteria[0],
        { ...lens.criteria[1], id: lens.criteria[0].id },
      ],
    },
    {
      ...lens,
      criteria: [
        lens.criteria[0],
        { ...lens.criteria[1], dimension: "mandatory_requirements" },
      ],
    },
  ])
    await assert.rejects(saveLocalReview(transport, target, result, invalid));
  assert.equal(calls, 0);
});

test("rejects revision mismatch and does not transport general results with a lens", async () => {
  let calls = 0;
  const transport = async () => {
    calls++;
    return receipt;
  };
  await assert.rejects(
    saveLocalReview(transport, { ...target, revision: 8 }, result, lens),
    /INVALID_REVISION_BINDING/u,
  );
  const general = await reviewResume(
    { revision },
    { evaluateQuality: judge.evaluateQuality },
  );
  await assert.rejects(
    saveLocalReview(transport, target, general, lens),
    /INVALID_LENS_BINDING/u,
  );
  assert.equal(calls, 0);
});

test("rejects a mismatched job receipt or altered assessment even when the supplied lens digest matches", async () => {
  for (const patch of [
    { matchScore: result.match.score - 1 },
    { lensHash: "0".repeat(64) },
    { revision: 9 },
    { trust: "verified" },
  ]) {
    await assert.rejects(
      saveLocalReview(
        async () => ({ ...receipt, record: { ...receipt.record, ...patch } }),
        target,
        result,
        lens,
      ),
    );
  }
  const altered = structuredClone(result);
  altered.match.dimensions[0].assessments[0].id = "unknown";
  await assert.rejects(validateLocalLens(altered, lens));
  await assert.rejects(
    validateLocalLens(
      { ...result, unresolvedMandatoryIds: ["criterion-2"] },
      lens,
    ),
  );
});
