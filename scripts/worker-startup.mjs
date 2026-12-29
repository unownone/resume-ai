import { readdirSync } from "node:fs";
// Exercise Wrangler's actual ESM initialization order, including SQL imports.
// Never bind a remote database, Firebase credentials or a provider.
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const dir = resolve(process.argv[2]);
const mf = new Miniflare(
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
    bindings: { FIREBASE_PROJECT: "synthetic-preview" },
    outboundService: () => new Response("Offline", { status: 503 }),
  }),
);
try {
  await mf.ready;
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
