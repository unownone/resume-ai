import test from "node:test";
import assert from "node:assert/strict";
import { isPosthogProxyPath, posthogProxyResponse } from "./posthog-proxy.ts";

test("recognizes only the first-party ingest prefix", () => {
  assert.equal(isPosthogProxyPath("/ingest/e"), true);
  assert.equal(isPosthogProxyPath("/ingest/static/array.js"), true);
  assert.equal(isPosthogProxyPath("/api/workspace"), false);
  assert.equal(isPosthogProxyPath("/analytics"), false);
});

test("rejects unknown proxy paths and never forwards app cookies or auth", async () => {
  const denied = await posthogProxyResponse(new Request("https://resumes.ikr.one/ingest/admin"));
  assert.equal(denied.status, 404);

  const calls: Request[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(new Request(input, init));
    return new Response("ok", { status: 200 });
  }) as typeof fetch;
  try {
    const response = await posthogProxyResponse(
      new Request("https://resumes.ikr.one/ingest/e/?ip=1", {
        method: "POST",
        headers: {
          Cookie: "session=secret",
          Authorization: "Bearer firebase-app-token",
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://eu.i.posthog.com/e/?ip=1");
    assert.equal(calls[0]?.headers.get("cookie"), null);
    assert.equal(calls[0]?.headers.get("authorization"), null);
  } finally {
    globalThis.fetch = original;
  }
});

test("forwards PostHog project tokens and static assets to the EU hosts", async () => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(input) + " " + (new Headers(init?.headers).get("authorization") ?? ""));
    return new Response("ok", { status: 200 });
  }) as typeof fetch;
  try {
    await posthogProxyResponse(
      new Request("https://resumes.ikr.one/ingest/flags/?v=2", {
        method: "POST",
        headers: { Authorization: "Bearer phc_public" },
        body: "{}",
      }),
    );
    await posthogProxyResponse(new Request("https://resumes.ikr.one/ingest/static/array.js"));
    assert.equal(calls[0], "https://eu.i.posthog.com/flags/?v=2 Bearer phc_public");
    assert.equal(calls[1], "https://eu-assets.i.posthog.com/static/array.js ");
  } finally {
    globalThis.fetch = original;
  }
});
