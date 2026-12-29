import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
// Exercise Wrangler's actual ESM initialization order, including SQL imports.
// Never bind a remote database, Firebase credentials or a provider.
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const dir = resolve(process.argv[2]);
const start = async (bindings, outboundService) =>
  new Miniflare(
    await convertV4MiniflareOptions({
      compatibilityDate: "2026-05-01",
      compatibilityFlags: ["nodejs_compat"],
      modulesRoot: dir,
      modules: [
        { type: "ESModule", path: join(dir, "cloudflare.js") },
        ...readdirSync(dir)
          .filter((f) => f.endsWith(".sql"))
          .map((f) => ({ type: "Text", path: join(dir, f) })),
      ],
      d1Databases: ["DB"],
      bindings,
      serviceBindings: { ASSETS: () => new Response("Synthetic shell") },
      outboundService:
        outboundService ?? (() => new Response("Offline", { status: 503 })),
    }),
  );
const host = "https://fixture.resumes-preview.ikr.one";
const page = "/__review-calibration";
const mf = await start({ FIREBASE_PROJECT: "synthetic-preview" });
try {
  await mf.ready;
  for (const path of [page, "/api" + page]) {
    assert.equal((await mf.dispatchFetch(host + path)).status, 404);
  }
  for (const path of [
    "feedback/tags",
    "feedback/list",
    "local/availability",
    "usage",
  ]) {
    const res = await mf.dispatchFetch(
      "https://fixture.invalid/api/reviews/" + path,
      {
        method: "POST",
        headers: {
          Origin: "https://fixture.invalid",
          "Content-Type": "application/json",
        },
        body: "{}",
      },
    );
    assert.equal(res.status, 401, path);
    assert.equal((await res.json()).error, "AUTH_REQUIRED", path);
  }
  console.log("Bundled Worker started and protected private review routes");
} finally {
  await mf.dispose();
}

// Ephemeral synthetic issuer and offline provider. No outgoing network.
const { publicKey, privateKey } = await generateKeyPair("RS256");
const key = { ...(await exportJWK(publicKey)), kid: "fixture", alg: "RS256" };
const token = await new SignJWT({
  firebase: { sign_in_provider: "google.com" },
})
  .setProtectedHeader({ alg: "RS256", kid: key.kid })
  .setSubject("fixture")
  .setAudience("jobos-staging")
  .setIssuer("https://securetoken.google.com/jobos-staging")
  .setIssuedAt()
  .setExpirationTime("5m")
  .sign(privateKey);
let calls = 0;
const staging = await start(
  {
    TYPESAFE_API_KEY: "fixture-only-key",
    FIREBASE_PROJECT: "jobos-staging",
    REVIEW_CALIBRATION_RUN_ID: "resume-ai-jev-calibration-2026-12-28-v1",
    REVIEW_CALIBRATION_BINDING_ID: "6defa5f4-1ab4-43ff-94e6-467c2c951cf6",
  },
  async (req) => {
    if (
      req.url ===
      "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
    )
      return Response.json({ keys: [key] });
    assert.equal(req.url, "https://api.typesafe.ai/v1/systemone");
    calls++;
    return new Response("fixture", { status: 402 });
  },
);
try {
  for (const path of [page, "/api" + page]) {
    assert.equal(
      (await staging.dispatchFetch("https://resumes.ikr.one" + path)).status,
      404,
    );
  }
  const shell = await staging.dispatchFetch(host + page);
  assert.equal(shell.status, 200);
  assert.match(shell.headers.get("cache-control"), /no-store/);
  assert.equal(await shell.text(), "Synthetic shell");
  const denied = await staging.dispatchFetch(host + "/api" + page, {
    method: "POST",
    headers: { Origin: host },
    body: "{}",
  });
  assert.equal(denied.status, 401);
  const db = await staging.getD1Database("DB");
  for (const file of [
    "../migrations/0004_review_guest_trials.sql",
    "review-calibration-staging.sql",
  ]) {
    const ddl = readFileSync(new URL(file, import.meta.url), "utf8")
      .replace(/^--.*$/gm, "")
      .trim();
    await db.batch(ddl.split(/\n(?=CREATE )/).map((sql) => db.prepare(sql)));
  }
  const runId = "resume-ai-jev-calibration-2026-12-28-v1";
  await db
    .prepare(
      "INSERT INTO review_calibration_runs(id,operator_digest,binding_id,expires_at,state,updated_at) VALUES(?,?,?,?,'ready',?)",
    )
    .bind(
      runId,
      createHash("sha256").update("calibration-operator:fixture").digest("hex"),
      "6defa5f4-1ab4-43ff-94e6-467c2c951cf6",
      Date.now() + 900000,
      Date.now(),
    )
    .run();
  const send = (body) =>
    staging.dispatchFetch(host + "/api" + page, {
      method: "POST",
      headers: {
        Origin: host,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const check = await send({ action: "preflight", runId });
  assert.equal(check.status, 200);
  assert.equal((await check.json()).appAllowanceReady, true);
  assert.equal(calls, 0);
  const body = { action: "run", runId, confirm: "RUN_SYNTHETIC_PROMO_ONLY" };
  const response = await send(body);
  const report = await response.json();
  assert.equal(response.status, 200, report.error);
  assert.equal(report.status, "failed");
  assert.equal(report.failure, "free-credit-exhausted");
  assert.equal((await send(body)).status, 409);
  assert.equal(calls, 1);
  assert.equal(
    (await db.prepare("SELECT state FROM review_calibration_runs").first())
      .state,
    "failed",
  );
  const budget = await db
    .prepare(
      "SELECT reserved_calls,reserved_tokens FROM review_provider_allowances",
    )
    .first();
  assert.equal(budget.reserved_calls, 1);
  assert.equal(budget.reserved_tokens, 64000);
  console.log(
    "Bundled claim and first reservation passed, synthetic 402 stopped dispatch, replay blocked",
  );
  console.log(
    "Calibration shell restricted to configured preview, Firebase auth required",
  );
} finally {
  await staging.dispose();
}
