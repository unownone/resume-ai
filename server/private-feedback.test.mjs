import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "./worker.ts";

const origin = "https://resumes.ikr.one";
const env = { VITE_POSTHOG_KEY: "synthetic" };
const sample = {
  id: crypto.randomUUID(),
  kind: "bug",
  message: "The menu closes too quickly.",
};
const post = (body, headers = {}, config = env) =>
  handle(
    new Request(origin + "/api/feedback", {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: "session=private",
        Authorization: "private",
        "CF-Connecting-IP": "192.0.2.2",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    config,
  );

test("notes reject unapproved fields and respect opt outs", async (t) => {
  const sink = t.mock.method(globalThis, "fetch", async () => new Response());
  for (const patch of [
    { kind: "other" },
    { id: "user" },
    { email: "private" },
    { diagnostics: {} },
    { screen: "editor" },
    { message: 3 },
  ]) {
    assert.equal((await post({ ...sample, ...patch })).status, 400);
  }
  assert.equal((await post({ ...sample, message: "  " })).status, 422);
  for (const message of [
    "test@example.test",
    "https://example.test",
    "Bearer abc",
    "Resume.pdf",
    "Work experience",
    "123 456 7890",
  ])
    assert.equal((await post({ ...sample, message })).status, 422);
  assert.equal(
    (await post({ ...sample, message: "a".repeat(8200) })).status,
    413,
  );
  for (const headers of [{ "Sec-GPC": "1" }, { DNT: "1" }])
    assert.equal((await post(sample, headers)).status, 503);
  assert.equal(
    (await post(sample, { Origin: "https://other.example" })).status,
    403,
  );
  assert.equal((await post(sample, {}, {})).status, 503);
  assert.equal(
    (
      await post(
        sample,
        {},
        { ...env, VITE_POSTHOG_HOST: "https://other.example" },
      )
    ).status,
    503,
  );
  assert.equal(sink.mock.callCount(), 0);
});

test("only intentional sanitized notes go to EU capture, retries deduplicate", async (t) => {
  let fail = true;
  const sink = t.mock.method(globalThis, "fetch", async () => {
    if (fail) throw new Error("offline");
    return new Response();
  });
  assert.equal((await post(sample)).status, 502);
  fail = false;
  for (const response of await Promise.all([post(sample), post(sample)]))
    assert.equal(response.status, 201);
  assert.equal((await post({ ...sample, kind: "feedback" })).status, 409);
  assert.equal(sink.mock.callCount(), 2);
  for (const call of sink.mock.calls) {
    const [url, options] = call.arguments;
    assert.equal(url, "https://eu.i.posthog.com/capture/");
    assert.deepEqual(options.headers, { "Content-Type": "application/json" });
    assert.equal(options.credentials, "omit");
    assert.deepEqual(JSON.parse(options.body), {
      api_key: "synthetic",
      event: "resume_feedback_note",
      uuid: sample.id,
      distinct_id: sample.id,
      properties: {
        kind: sample.kind,
        message: sample.message,
        $process_person_profile: false,
        $geoip_disable: true,
        $ip: null,
      },
    });
  }
});
test("rate limits new submissions even if delivery fails", async (t) => {
  const sink = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 503 }),
  );
  for (let n = 0; n < 6; n++)
    assert.equal(
      (
        await post(
          { ...sample, id: crypto.randomUUID() },
          { "CF-Connecting-IP": "192.0.2.5" },
        )
      ).status,
      n < 5 ? 502 : 429,
    );
  assert.equal(sink.mock.callCount(), 5);
});
