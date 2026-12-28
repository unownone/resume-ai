import assert from "node:assert/strict";
import test from "node:test";
import {
  currentReviewRevisionHash,
  verifyReviewBinding,
} from "./review-binding.ts";
import { database } from "../server/local-db.ts";
import { operations } from "../server/service.ts";
import { prepareReviewRevision } from "../server/review-source.ts";

test("browser revision hash matches the server review-source contract", async () => {
  const db = database();
  const owner = operations(
    db,
    "binding-test",
    "https://example.test",
    true,
    true,
  );
  const {
    drafts: [sample],
  } = await owner("workspace", {});
  const children = [
    {
      id: "header",
      type: "header",
      text: "Fictional Candidate",
      hidden: false,
    },
    {
      id: "section",
      type: "section",
      text: "Experience",
      children: [
        {
          id: "role",
          type: "paragraph",
          text: "Built a reporting system",
          dates: "2022 - 2024",
        },
        {
          id: "detail",
          type: "paragraph",
          text: "Consultant",
          trailingDetail: { text: "Remote" },
        },
        { id: "private", type: "paragraph", text: "Omitted", hidden: true },
      ],
    },
  ];
  const saved = await owner("draft_save", {
    id: sample.id,
    revision: sample.revision,
    folderId: sample.folderId,
    name: "Synthetic",
    design: sample.design,
    children,
  });
  const draft = saved.drafts[0];
  const serverRevision = await prepareReviewRevision(db, "binding-test", {
    id: draft.id,
    revision: draft.revision,
  });
  assert.equal(await currentReviewRevisionHash(draft), serverRevision.hash);
  assert.notEqual(
    await currentReviewRevisionHash({ ...draft, revision: draft.revision + 1 }),
    serverRevision.hash,
  );
});

test("evidence binding rejects stale hashes, offsets, quotes and unknown blocks", () => {
  const base = {
    reviewedRevisionHash: "a".repeat(64),
    currentRevisionHash: "a".repeat(64),
    blocks: [{ id: "role", text: "Built a reporting system", visible: true }],
    evidence: [{ blockId: "role", start: 0, end: 5, quote: "Built" }],
  };
  assert.equal(verifyReviewBinding(base), true);
  assert.equal(
    verifyReviewBinding({ ...base, currentRevisionHash: "b".repeat(64) }),
    false,
  );
  assert.equal(
    verifyReviewBinding({
      ...base,
      evidence: [{ ...base.evidence[0], quote: "Wrong" }],
    }),
    false,
  );
  assert.equal(
    verifyReviewBinding({
      ...base,
      evidence: [{ ...base.evidence[0], end: 99 }],
    }),
    false,
  );
  assert.equal(
    verifyReviewBinding({
      ...base,
      evidence: [{ ...base.evidence[0], blockId: "other" }],
    }),
    false,
  );
  assert.equal(
    verifyReviewBinding({
      ...base,
      evidence: [{ ...base.evidence[0], start: -1 }],
    }),
    false,
  );
});
