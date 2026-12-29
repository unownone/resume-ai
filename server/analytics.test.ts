import test from "node:test";
import assert from "node:assert/strict";
import { captureServerEvent, mcpClientLabel, productionAnalytics } from "./analytics.ts";

test("sends server events only for the production host", () => {
  assert.equal(productionAnalytics({ hostname: "resumes.ikr.one", key: "phc_test" }), true);
  assert.equal(productionAnalytics({ hostname: "localhost", key: "phc_test" }), false);
  assert.equal(productionAnalytics({ hostname: "demo.resumes-preview.ikr.one", key: "phc_test" }), false);
  assert.equal(productionAnalytics({ hostname: "resumes.ikr.one" }), false);
});

test("drops personal or content-bearing properties from server events", async () => {
  const calls: { url: string; body: string }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: String(init?.body ?? "") });
    return new Response("1", { status: 200 });
  }) as typeof fetch;
  try {
    captureServerEvent(
      { hostname: "resumes.ikr.one", key: "phc_test", host: "https://eu.i.posthog.com" },
      "firebase-uid-1",
      "mcp_tool_called",
      {
        tool: "draft_fork",
        success: true,
        duration_ms: 12,
        email: "owner@example.com",
        arguments: { name: "Secret" },
        resume_name: "Secret",
      },
    );
    await Promise.resolve();
    assert.equal(calls.length, 1);
    const payload = JSON.parse(calls[0]!.body) as { distinct_id: string; properties: Record<string, unknown> };
    assert.equal(payload.distinct_id, "firebase-uid-1");
    assert.equal(payload.properties.tool, "draft_fork");
    assert.equal(payload.properties.source, "server");
    assert.equal(payload.properties.email, undefined);
    assert.equal(payload.properties.arguments, undefined);
    assert.equal(payload.properties.resume_name, undefined);
  } finally {
    globalThis.fetch = original;
  }
});

test("does not send preview traffic and sanitizes MCP client labels", async () => {
  let called = false;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    called = true;
    return new Response("1", { status: 200 });
  }) as typeof fetch;
  try {
    captureServerEvent({ hostname: "preview.example", key: "phc_test" }, "uid", "mcp_tool_called", { tool: "workspace" });
    await Promise.resolve();
    assert.equal(called, false);
    assert.equal(mcpClientLabel("Cursor"), "Cursor");
    assert.equal(mcpClientLabel("owner@example.com"), "mcp_client");
  } finally {
    globalThis.fetch = original;
  }
});
