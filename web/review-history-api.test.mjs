import assert from "node:assert/strict";
import test from "node:test";
import {
  deleteReviewHistory,
  fetchReviewHistory,
  parseReviewHistory,
} from "./review-history-api.ts";

const target = { id: "draft-a", revision: 4 };
const item = {
  jobId: "rj_00000000-0000-4000-8000-000000000001",
  createdAt: 1000,
  revisionId: "draft-a:3",
  revisionHash: "a".repeat(64),
  lensHash: null,
  rubric: "2.0.0-draft",
  parser: "editor-tree/1",
  prompt: "p1",
  model: "jev-1.16.0",
  qualityScore: 72,
  matchScore: null,
};
test("history metadata is validated and constrained to the requested private draft", () => {
  assert.deepEqual(
    parseReviewHistory({ items: [item] }, { id: "draft-a", revision: 4 }).items,
    [item],
  );
  assert.throws(() =>
    parseReviewHistory(
      { items: [{ ...item, revisionId: "draft-b:3" }] },
      target,
    ),
  );
  assert.throws(() =>
    parseReviewHistory({ items: [{ ...item, qualityScore: 101 }] }, target),
  );
  assert.throws(() => parseReviewHistory({ items: [item, item] }, target));
  assert.throws(() =>
    parseReviewHistory({ items: [{ ...item, lensHash: "bad" }] }, target),
  );
});
test("history fetch uses the signed-in resume scope and delete requires an acknowledged result", async () => {
  const calls = [];
  const transport = async (path, body) => {
    calls.push([path, body]);
    if (path === "history") return { items: [item] };
    if (path === "delete") return { deleted: true, jobId: body.jobId };
    throw Error("unexpected");
  };
  assert.equal((await fetchReviewHistory(transport, target)).items.length, 1);
  await deleteReviewHistory(transport, item.jobId);
  assert.deepEqual(calls, [
    ["history", { target: { id: "draft-a" }, limit: 20 }],
    ["delete", { jobId: item.jobId, confirm: true }],
  ]);
  await assert.rejects(
    deleteReviewHistory(async () => ({ deleted: false }), item.jobId),
  );
});

test("private history loads exact engine results and verifies deletion against the account handler", async () => {
  const { database } = await import("../server/local-db.ts");
  const { operations } = await import("../server/service.ts");
  const { createReviewHandler } = await import("../server/review-hosted.ts");
  const { createJevTransport, HOSTED_REVIEW_MODEL } =
    await import("../server/review-hosted-provider.ts");
  const { fetchReviewHistoryResult } = await import("./review-history-api.ts");
  const origin = "https://local.test",
    db = database(),
    owner = "synthetic-history";
  const call = operations(db, owner, origin, true, true);
  const {
    drafts: [draft],
  } = await call("workspace", {});
  await call("draft_save", {
    id: draft.id,
    revision: draft.revision,
    folderId: draft.folderId,
    name: "Fictional",
    design: draft.design,
    children: [
      {
        id: "one",
        type: "paragraph",
        text: "Built SQL reporting pipelines, reducing latency by half.",
      },
    ],
  });
  const target = { id: draft.id, revision: draft.revision + 1 };
  const handler = createReviewHandler(
    db,
    createJevTransport("synthetic-test-only", async (_, init) => {
      const questions = JSON.parse(init.body).questions;
      const answers = Object.fromEntries(
        Object.keys(questions).map((q) => [
          q,
          {
            type: "choice",
            choice: q.startsWith("rating") ? "r3" : "b0",
            probabilities: {},
            confidence: 0.9,
          },
        ]),
      );
      return Response.json({
        model: HOSTED_REVIEW_MODEL,
        answers,
        usage: { input_tokens: 123, output_tokens: 12 },
      });
    }),
  );
  const api = (uid) => async (action, body) => {
    const response = await handler(
      new Request(origin + "/api/reviews/" + action, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      uid,
    );
    assert.equal(response.status, 200);
    return response.json();
  };
  const transport = api(owner);
  const request = {
    target,
    consent: true,
    idempotencyKey: "synthetic-history-key_0001",
  };
  const { quoteDigest, expiresAt } = await transport("quote", request);
  const started = await transport("start", {
    ...request,
    quoteDigest,
    expiresAt,
  });
  assert.equal(started.status, "committed");
  const {
    items: [item],
  } = await fetchReviewHistory(transport, target);
  assert.deepEqual(
    await fetchReviewHistoryResult(transport, item, target),
    started.result,
  );
  await assert.rejects(
    fetchReviewHistoryResult(
      transport,
      { ...item, prompt: "mismatch" },
      target,
    ),
  );
  assert.deepEqual(
    (await fetchReviewHistory(api("other-owner"), target)).items,
    [],
  );
  await deleteReviewHistory(transport, item.jobId);
  assert.deepEqual((await fetchReviewHistory(transport, target)).items, []);
});
