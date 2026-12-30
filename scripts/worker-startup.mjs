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
  for (const path of [
    page,
    "/api" + page,
    "/api" + page + "/diagnostic",
    "/api" + page + "/preflight",
    "/api" + page + "/run",
  ]) {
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
const unexpectedOutbound=[];
const staging = await start(
  {
    TYPESAFE_API_KEY: "fixture-only-key",
    VITE_POSTHOG_KEY: "phc_fixture_only",
    VITE_POSTHOG_HOST: "https://analytics.fixture.invalid",
    FIREBASE_PROJECT: "jobos-staging",
    REVIEW_CALIBRATION_RUN_ID: "resume-ai-jev-calibration-2026-12-29-v7",
    REVIEW_CALIBRATION_BINDING_ID: "6defa5f4-1ab4-43ff-94e6-467c2c951cf6",
  },
  async (req) => {
    if (
      req.url ===
      "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
    )
      return Response.json({ keys: [key] });
    if(req.url!=="https://api.typesafe.ai/v1/systemone") {
      unexpectedOutbound.push(req.url);
      return new Response("Unexpected offline destination",{status:503});
    }
    calls++;
    return new Response("fixture", { status: 402 });
  },
);
try {
  for (const path of [
    page,
    "/api" + page,
    "/api" + page + "/diagnostic",
    "/api" + page + "/preflight",
    "/api" + page + "/run",
  ]) {
    assert.equal(
      (await staging.dispatchFetch("https://resumes.ikr.one" + path)).status,
      404,
    );
  }
  const shell = await staging.dispatchFetch(host + page);
  assert.equal(shell.status, 200);
  assert.match(shell.headers.get("cache-control"), /no-store/);
  assert.equal(await shell.text(), "Synthetic shell");
  const read = (path, overrides = {}) =>
    staging.dispatchFetch(host + "/api" + page + path, {
      method: "POST",
      headers: {
        Origin: host,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      ...overrides,
    });
  const probe = (options) => read("/diagnostic", options);
  const approval = (options) => read("/preflight", options);
  const runId = "resume-ai-jev-calibration-2026-12-29-v7";
  const runHeaders = { Origin: host, Authorization: "Bearer " + token,
    "Content-Type": "application/json", "X-Calibration-Confirmation": "RUN_SYNTHETIC_PROMO_ONLY",
    "X-Calibration-Run-ID":runId,"X-Calibration-Expires-At":"1" };
  const run = (options = {}, suffix = "") => read("/run" + suffix, { headers: runHeaders, ...options });
  const transportHeaders = { Origin:host,Authorization:"Bearer "+token,"Content-Type":"application/json","X-Calibration-Confirmation":"CHECK_TRANSPORT_ONLY"};
  const transport = (options = {}, suffix = "") => run({headers: transportHeaders, ...options},suffix);
  const db = await staging.getD1Database("DB");
  const schemaCount = () =>
    db.prepare("SELECT COUNT(*) AS n FROM sqlite_master").first("n");
  const initial = await schemaCount();
  const capability=await staging.dispatchFetch(host+"/api/reviews/capability");
  assert.deepEqual(await capability.json(),{account:false});
  assert.equal(capability.headers.has("set-cookie"),false);
  assert.equal(await schemaCount(),initial); // capability must bypass initialization
  for (const checkRead of [probe, approval]) {
    assert.equal((await checkRead({ method: "GET" })).status, 405);
    assert.equal((await checkRead({ headers: { Origin: host } })).status, 401);
    assert.equal(
      (
        await checkRead({
          headers: {
            Origin: "https://other.invalid",
            Authorization: "Bearer " + token,
          },
        })
      ).status,
      403,
    );
    assert.equal((await checkRead()).status, 503);
  }
  assert.equal((await run({method:"GET"})).status,405);
  assert.equal((await run({headers:{Origin:host}})).status,401);
  assert.equal((await run({headers:{...runHeaders,Origin:"https://other.invalid"}})).status,403);
  assert.equal((await run({headers:{Origin:host,Authorization:"Bearer "+token}})).status,400);
  assert.equal((await run({headers:{...runHeaders,"X-Calibration-Confirmation":"wrong"}})).status,400);
  assert.equal((await run({}, "?runId=other")).status,400);
  assert.equal((await run({body:"{}"})).status,400);
  assert.equal((await run()).status,503);
  assert.equal((await transport()).status,503);
  assert.equal((await transport({headers:{Origin:host}})).status,401);
  assert.equal((await transport({headers:{...transportHeaders,Origin:"https://other.invalid"}})).status,403);
  assert.equal((await transport({body:"{}"})).status,400);
  assert.equal((await transport({}, "?runId=other")).status,400);
  assert.equal(await schemaCount(), initial);
  const denied = await staging.dispatchFetch(host + "/api" + page, {
    method: "POST",
    headers: { Origin: host },
    body: "{}",
  });
  assert.equal(denied.status, 401);
  for (const file of [
    "../migrations/0004_review_guest_trials.sql",
    "review-calibration-staging.sql",
  ]) {
    const ddl = readFileSync(new URL(file, import.meta.url), "utf8")
      .replace(/^--.*$/gm, "")
      .trim();
    await db.batch(ddl.split(/\n(?=CREATE )/).map((sql) => db.prepare(sql)));
  }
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
  // A valid Firebase subject cannot distinguish absent and mismatched operator rows.
  const compareMiss = async () => {
    for (const res of [
      await probe(),
      await approval(),
      await send({ action: "preflight", runId }),
    ]) {
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), { error: "OPERATOR_UNAVAILABLE" });
    }
  };
  for (const column of ["id", "binding_id", "operator_digest"]) {
    const previous = await db
      .prepare("SELECT " + column + " FROM review_calibration_runs")
      .first(column);
    await db
      .prepare("UPDATE review_calibration_runs SET " + column + "='other'")
      .run();
    await compareMiss();
    assert.equal((await run()).status,404);
    assert.equal((await transport()).status,404);
    await db
      .prepare("UPDATE review_calibration_runs SET " + column + "=?")
      .bind(previous)
      .run();
  }
  await db.prepare("UPDATE review_calibration_runs SET expires_at=1").run();
  const expiredProbe = await (await probe()).json();
  assert.equal(expiredProbe.code, "DIAGNOSTIC_OK");
  const expired = await send({ action: "preflight", runId });
  assert.equal(expired.status, 200);
  const original = await expired.json();
  assert.equal(original.expiresAt, 1);
  assert.deepEqual(expiredProbe.approval,original);
  assert.deepEqual(await (await transport()).json(),{code:"TRANSPORT_OK",approval:original});
  const empty = await approval();
  assert.equal(empty.status, 200);
  assert.equal((await run()).status,403);
  assert.deepEqual(await empty.json(), original);
  assert.equal(
    await db
      .prepare("SELECT COUNT(*) AS n FROM review_provider_allowances")
      .first("n"),
    0,
  );
  assert.equal(
    await db
      .prepare("SELECT expires_at FROM review_calibration_runs")
      .first("expires_at"),
    1,
  );
  assert.equal(calls, 0);
  await db
    .prepare("UPDATE review_calibration_runs SET expires_at=?")
    .bind(Date.now() + 900000)
    .run();
  const check = await send({ action: "preflight", runId });
  assert.equal(check.status, 200);
  const approved = await check.json();
  assert.equal(approved.appAllowanceReady, true);
  assert.deepEqual(await (await approval()).json(), approved);
  assert.deepEqual(await (await probe()).json(),{code:"DIAGNOSTIC_OK",approval:approved});
  assert.deepEqual(await (await transport()).json(),{code:"TRANSPORT_OK",approval:approved});
  assert.equal((await run()).status,403);
  runHeaders["X-Calibration-Expires-At"]=String(approved.expiresAt);
  assert.equal((await run({headers:{...runHeaders,"X-Calibration-Run-ID":"resume-ai-jev-calibration-2026-12-28-v1"}})).status,400);
  assert.equal((await run({headers:{...runHeaders,"X-Calibration-Run-ID":"resume-ai-jev-calibration-2026-12-29-v2"}})).status,400);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM review_provider_allowances").first("n"),0);
  assert.equal(calls, 0);
  const body = { action: "run", runId, expiresAt:approved.expiresAt, confirm: "RUN_SYNTHETIC_PROMO_ONLY" };
  for (const input of ["{", JSON.stringify(body), "x".repeat(2048)])
    for (const checkRead of [probe, approval, transport, run])
      assert.equal((await checkRead({ body: input })).status, 400);
  assert.equal(calls, 0);
  const response = await run();
  const report = await response.json();
  assert.equal(response.status, 200, report.error);
  assert.equal(report.status, "failed");
  assert.equal(report.failure, "free-credit-exhausted");
  assert.equal((await run()).status, 409);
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
  // Local fixture only: expired, already claimed and missing operator records.
  await db.prepare("UPDATE review_calibration_runs SET expires_at=1").run();
  const snapshot = async () =>
    Promise.all(
      ["review_calibration_runs", "review_provider_allowances"].map((t) =>
        db.prepare("SELECT * FROM " + t).first(),
      ),
    );
  const before = await snapshot();
  const diagnostic = await probe();
  assert.equal(diagnostic.status, 200);
  const terminal=await diagnostic.json();
  assert.equal(terminal.code,"DIAGNOSTIC_OK");
  assert.equal(terminal.approval.state,"failed");
  assert.deepEqual(await (await transport()).json(),{code:"TRANSPORT_OK",approval:terminal.approval});
  assert.deepEqual(await snapshot(), before);
  await db
    .prepare("UPDATE review_calibration_runs SET operator_digest='other'")
    .run();
  assert.equal((await probe()).status, 404);
  assert.equal(calls, 1);
  console.log(
    "Expired diagnostic passed without provider requests, D1 or schema writes",
  );
  const dark=await staging.dispatchFetch(host+"/api/reviews/start",{method:"POST",headers:{Origin:host,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:"{}"});
  assert.equal(dark.status,503);
  assert.equal((await dark.json()).error,"HOSTED_REVIEW_DISABLED");
  assert.equal(calls,1);
  assert.deepEqual(unexpectedOutbound,[]);
  console.log(
    "Bodyless run claim and first reservation passed, synthetic 402 stopped dispatch, both transports replay blocked; preview analytics zero attempts",
  );
  console.log(
    "Calibration shell restricted to configured preview, Firebase auth required",
  );
} finally {
  await staging.dispose();
}

// Historical v1/v2 may still be configured for read-only checks but can never start,
// even with a synthetic ready row, a valid operator and an unused allowance.
for(const retiredId of ["resume-ai-jev-calibration-2026-12-28-v1","resume-ai-jev-calibration-2026-12-29-v2","resume-ai-jev-calibration-2026-12-29-v3","resume-ai-jev-calibration-2026-12-29-v4","resume-ai-jev-calibration-2026-12-29-v5","resume-ai-jev-calibration-2026-12-29-v6"]) {
const legacy=await start({
  TYPESAFE_API_KEY:"fixture-only-key",FIREBASE_PROJECT:"jobos-staging",
  REVIEW_CALIBRATION_RUN_ID:retiredId,REVIEW_CALIBRATION_BINDING_ID:"6defa5f4-1ab4-43ff-94e6-467c2c951cf6",
},async req=>{
  if(req.url==="https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
    return Response.json({keys:[key]});
  throw Error("retired run must never dispatch");
});
try {
  const db=await legacy.getD1Database("DB");
  for(const file of ["../migrations/0004_review_guest_trials.sql","review-calibration-staging.sql"]) {
    const ddl=readFileSync(new URL(file,import.meta.url),"utf8").replace(/^--.*$/gm,"").trim();
    await db.batch(ddl.split(/\n(?=CREATE )/).map(sql=>db.prepare(sql)));
  }
  const expires=Date.now()+600000;
  await db.prepare("INSERT INTO review_calibration_runs(id,operator_digest,binding_id,expires_at,state,updated_at) VALUES(?,?,?,?,'ready',?)")
    .bind(retiredId,createHash("sha256").update("calibration-operator:fixture").digest("hex"),"6defa5f4-1ab4-43ff-94e6-467c2c951cf6",expires,Date.now()).run();
  const headers={Origin:host,Authorization:"Bearer "+token,"Content-Type":"application/json"};
  const send=(path,extra={})=>legacy.dispatchFetch(host+"/api"+page+path,{method:"POST",headers:{...headers,...extra}});
  const before=await db.prepare("SELECT * FROM review_calibration_runs").first();
  const checked=await (await send("/run",{"X-Calibration-Confirmation":"CHECK_TRANSPORT_ONLY"})).json();
  assert.equal(checked.code,"TRANSPORT_OK");
  assert.equal(checked.approval.runId,retiredId);
  assert.equal(checked.approval.appAllowanceReady,false);
  for(const id of ["resume-ai-jev-calibration-2026-12-28-v1","resume-ai-jev-calibration-2026-12-29-v2","resume-ai-jev-calibration-2026-12-29-v3","resume-ai-jev-calibration-2026-12-29-v4","resume-ai-jev-calibration-2026-12-29-v5","resume-ai-jev-calibration-2026-12-29-v6","resume-ai-jev-calibration-2026-12-29-v7"])
    assert.equal((await send("/run",{"X-Calibration-Confirmation":"RUN_SYNTHETIC_PROMO_ONLY","X-Calibration-Run-ID":id,"X-Calibration-Expires-At":String(expires)})).status,400);
  assert.deepEqual(await db.prepare("SELECT * FROM review_calibration_runs").first(),before);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM review_provider_allowances").first("n"),0);
  console.log("Configured ready retired run remains permanently read-only on native Worker, no provider or allowance mutation");
} finally {await legacy.dispose();}

}
