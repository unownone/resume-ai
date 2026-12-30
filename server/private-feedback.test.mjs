import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "./worker.ts";
import { database } from "./local-db.ts";

const origin = "https://resumes.example";
const make = (body, { ip, method = "POST", headers = {} } = {}) =>
  new Request(origin + "/api/feedback", {
    method,
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      ...(ip ? { "CF-Connecting-IP": ip } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const env = { DB: database() };

test("accepts private guest feedback with only allowlisted diagnostics", async () => {
  const response = await handle(
    make({
      kind: "bug",
      message: "The editor button did not respond.",
      email: "demo@example.test",
      diagnostics: { screen: "editor", build: "workspace-v1" },
    }),
    env,
  );
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { ok: true });
  const row = await env.DB.prepare(
    "SELECT kind,message,email,screen,build FROM private_feedback",
  ).first();
  assert.deepEqual(
    { ...row },
    {
      kind: "bug",
      message: "The editor button did not respond.",
      email: "demo@example.test",
      screen: "editor",
      build: "workspace-v1",
    },
  );
});

test("rejects invalid origin, methods, fields, and unapproved diagnostic data", async () => {
  const db = { DB: database() };
  assert.equal(
    (
      await handle(
        make(
          { kind: "feedback", message: "hello" },
          { headers: { Origin: "https://other.example" } },
        ),
        db,
      )
    ).status,
    403,
  );
  assert.equal(
    (await handle(make(undefined, { method: "GET" }), db)).status,
    405,
  );
  assert.equal(
    (
      await handle(
        make({ kind: "feedback", message: "hello", resumeText: "private" }),
        db,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await handle(
        make({
          kind: "feedback",
          message: "hello",
          diagnostics: {
            screen: "editor",
            build: "workspace-v1",
            userAgent: "secret",
          },
        }),
        db,
      )
    ).status,
    400,
  );
  assert.equal(
    (await handle(make({ kind: "feedback", message: "  " }), db)).status,
    400,
  );
  assert.equal(
    (
      await handle(
        make(
          { kind: "feedback", message: "hello" },
          { headers: { "Content-Type": "application/jsonp" } },
        ),
        db,
      )
    ).status,
    415,
  );
  assert.equal(
    (await handle(make({ kind: "feedback", message: "x".repeat(1501) }), db))
      .status,
    400,
  );
  assert.equal(
    (await db.DB.prepare("SELECT count(*) AS n FROM private_feedback").first())
      .n,
    0,
  );
});

test("caps body size and applies a per-isolate rate limit without storing address", async () => {
  const db = { DB: database() };
  const oversized = "x".repeat(9000);
  assert.equal(
    (await handle(make({ kind: "feedback", message: oversized }), db)).status,
    413,
  );
  const ip = "198.51.100.222";
  for (let i = 0; i < 5; i++) {
    assert.equal(
      (
        await handle(
          make({ kind: "support", message: "Please help" }, { ip }),
          db,
        )
      ).status,
      201,
    );
  }
  assert.equal(
    (
      await handle(
        make({ kind: "support", message: "Please help" }, { ip }),
        db,
      )
    ).status,
    429,
  );
  const columns = await db.DB.prepare(
    "PRAGMA table_info(private_feedback)",
  ).all();
  assert.equal(
    columns.results.some((row) => row.name === "ip" || row.name === "address"),
    false,
  );
});
