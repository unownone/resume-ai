import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "./worker.ts";
const origin = "https://resumes.ikr.one";
const env = { VITE_POSTHOG_KEY: "synthetic" };
const sample = { id: crypto.randomUUID(), screen: "editor", rating: 4 };
const post = (body, headers = {}, config = env, site = origin) =>
  handle(
    new Request(site + "/api/feedback/rating", {
      method: "POST",
      headers: {
        Origin: site,
        "Content-Type": "application/json",
        Cookie: "session=private",
        Authorization: "private",
        "CF-Connecting-IP": "192.0.2.1",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    config,
  );
test("ratings reject extra properties and invalid values and respect privacy signals", async (t) => {
  const sink = t.mock.method(globalThis, "fetch", async () => new Response());
  for (const patch of [
    { rating: 0 },
    { rating: 6 },
    { rating: 2.5 },
    { rating: "1" },
    { screen: "/private" },
    { id: "user" },
    { email: "private" },
    { message: "private" },
  ]) {
    assert.equal((await post({ ...sample, ...patch })).status, 400);
  }
  for (const headers of [{ "Sec-GPC": "1" }, { DNT: "1" }])
    assert.equal((await post(sample, headers)).status, 503);
  assert.equal(
    (await post(sample, { Origin: "https://other.example" })).status,
    403,
  );
  assert.equal((await post(sample, {}, {})).status, 503);
  assert.equal((await post(sample, {}, env, "http://localhost")).status, 503);
  assert.equal(sink.mock.callCount(), 0);
});
test("anonymous rating retries with stable UUID and coalesces duplicate sends", async (t) => {
  let failed = true;
  const sink = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: failed ? 500 : 200 }),
  );
  assert.equal((await post(sample)).status, 502);
  failed = false;
  for (const response of await Promise.all([post(sample), post(sample)]))
    assert.equal(response.status, 201);
  assert.equal((await post({ ...sample, rating: 2 })).status, 409);
  assert.equal(sink.mock.callCount(), 2);
  for (const call of sink.mock.calls) {
    const [url, options] = call.arguments;
    assert.equal(url, "https://eu.i.posthog.com/capture/");
    assert.deepEqual(options.headers, { "Content-Type": "application/json" });
    assert.equal(options.credentials, "omit");
    assert.deepEqual(JSON.parse(options.body), {
      api_key: "synthetic",
      event: "resume_feedback_rating",
      uuid: sample.id,
      distinct_id: sample.id,
      properties: {
        rating: 4,
        screen: "editor",
        $process_person_profile: false,
        $geoip_disable: true,
        $ip: null,
      },
    });
  }
});
