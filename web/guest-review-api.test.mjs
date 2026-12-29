import test from "node:test";
import assert from "node:assert/strict";
import { database } from "../server/local-db.ts";
import { createGuestReviewHandler } from "../server/review-hosted.ts";
import {
  createJevTransport,
  HOSTED_REVIEW_MODEL,
} from "../server/review-hosted-provider.ts";
import {
  guestPost,
  guestUsage,
  guestQuote,
  guestRequest,
  parseGuestJob,
} from "./guest-review-api.ts";

const nodes = [
  {
    id: "a",
    type: "paragraph",
    text: "Built data pipelines.",
    factId: "private",
    style: { color: "#222222" },
  },
  {
    id: "hide",
    type: "section",
    text: "Confidential",
    hidden: true,
    children: [{ type: "paragraph", id: "b", text: "Private note" }],
  },
];
test("guest snapshot excludes hidden subtrees and private references, rejects account balances", () => {
  const request = guestRequest(nodes);
  assert.doesNotMatch(JSON.stringify(request), /private|confidential|hide/i);
  assert.equal(request.snapshot.children[0].style.color, "#222222");
  assert.equal(
    guestUsage.safeParse({
      balance: { available: 5, reserved: 0, committed: 0 },
      trialLimit: 1,
      resetAt: null,
    }).success,
    false,
  );
});
for (const mode of ["general", "with JD", "cancel pending"])
  test("offline guest handler and browser transport " + mode, async (t) => {
    const combined = mode === "with JD";
    const entered = Promise.withResolvers(),
      release = Promise.withResolvers();
    const transport = createJevTransport("synthetic-key", async (_, init) => {
      if (mode === "cancel pending") {
        entered.resolve();
        await release.promise;
      }
      const body = JSON.parse(init.body);
      return Response.json({
        model: HOSTED_REVIEW_MODEL,
        answers: Object.fromEntries(
          Object.keys(body.questions).map((k) => [
            k,
            { type: "choice", choice: k.startsWith("rating") ? "r3" : k.startsWith("support") ? "b0" : Object.keys(body.questions[k].criteria).find(x=>/^r3b/.test(x))??"absent" },
          ]),
        ),
        usage: { input_tokens: 100, output_tokens: 10 },
      });
    });
    const handle = createGuestReviewHandler(database(), transport);
    let cookie = "";
    t.mock.method(globalThis, "fetch", async (path, init) => {
      assert.equal(init.credentials, "same-origin");
      assert.equal(init.redirect, "error");
      assert.match(path, /^\/api\/reviews\/guest\//);
      const origin = "https://example.test";
      const res = await handle(
        new Request(origin + path, {
          ...init,
          headers: { ...init.headers, Origin: origin, Cookie: cookie },
        }),
        "203.0.113.5",
      );
      cookie = res.headers.get("Set-Cookie")?.split(";")[0] ?? cookie;
      return res;
    });
    await assert.rejects(guestPost("usage", {}), /GUEST_TRIAL_REQUIRED/);
    assert.equal(
      guestUsage.parse(await guestPost("session", { consent: true })).balance
        .available,
      1,
    );
    const lens = {
      text: "Build pipelines",
      confirmed: true,
      criteria: [
        { id: "c", dimension: "core_responsibilities", start: 0, end: 15 },
      ],
    };
    const req = guestRequest(nodes, combined ? lens : undefined);
    const q = guestQuote.parse(await guestPost("quote", req));
    assert.equal(q.cost, 1);
    const pending = guestPost("start", {
      ...req,
      quoteDigest: q.quoteDigest,
      expiresAt: q.expiresAt,
    });
    if (mode === "cancel pending") {
      await Promise.race([
        entered.promise,
        pending.then(() => assert.fail("Expected a pending request")),
      ]);
      try {
        const replay = guestQuote.parse(await guestPost("quote", req));
        assert.equal(replay.jobStatus, "reserved");
        const cancelled = await parseGuestJob(
          await guestPost("cancel", { jobId: replay.jobId }),
          req,
          replay.jobId,
        );
        assert.equal(cancelled.status, "released");
        assert.equal(cancelled.balance.available, 1);
      } finally {
        release.resolve();
      }
      assert.equal(
        (await parseGuestJob(await pending, req)).status,
        "released",
      );
      return;
    }
    const raw = await pending;
    const job = await parseGuestJob(raw, req);
    assert.equal(job.status, "committed");
    assert.equal(job.result.quality.score, 75);
    assert.equal(!!job.result.match, combined);
    const tampered = structuredClone(raw);
    tampered.result.quality.dimensions[0].evidence[0].quote = "Fabricated";
    await assert.rejects(parseGuestJob(tampered, req), /Snapshot mismatch/);
    const replay = guestQuote.parse(await guestPost("quote", req));
    assert.equal(replay.cost, 0);
    assert.equal(replay.jobId, job.jobId);
    for (const path of ["status", "cancel"])
      assert.equal(
        (
          await parseGuestJob(
            await guestPost(path, { jobId: job.jobId }),
            req,
            job.jobId,
          )
        ).status,
        "committed",
      );
    assert.equal(
      guestUsage.parse(await guestPost("usage", {})).balance.available,
      0,
    );
    await assert.rejects(
      parseGuestJob(raw, guestRequest([{ ...nodes[0], text: "Changed" }])),
    );
    await assert.rejects(parseGuestJob(raw, req, "another-job"));
    await assert.rejects(
      parseGuestJob(
        { ...raw, result: { ...raw.result, providerId: "fixture" } },
        req,
      ),
    );
    if (combined)
      await assert.rejects(
        parseGuestJob(raw, {
          ...req,
          job: { ...lens, text: "Other criterion" },
        }),
      );
  });
