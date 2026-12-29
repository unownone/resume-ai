import { readdirSync } from "node:fs";
// Exercise Wrangler's actual ESM initialization order, including SQL imports.
// Never bind a remote database, Firebase credentials or a provider.
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const dir = resolve(process.argv[2]);
const start = async (bindings) =>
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
      outboundService: () => new Response("Offline", { status: 503 }),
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

const staging = await start({
  FIREBASE_PROJECT: "jobos-staging",
  REVIEW_CALIBRATION_RUN_ID: "resume-ai-jev-calibration-2026-12-28-v1",
  REVIEW_CALIBRATION_BINDING_ID: "6defa5f4-1ab4-43ff-94e6-467c2c951cf6",
});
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
  console.log(
    "Calibration shell restricted to configured preview, Firebase auth required",
  );
} finally {
  await staging.dispose();
}
