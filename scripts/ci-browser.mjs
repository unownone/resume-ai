// Run each check against a fresh, loopback-only fictional workspace.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.env.RESUME_TEST_PORT || 5253);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid local browser test port");
const checks = process.argv.slice(2);
const suites = checks.length ? checks : [
  "ui-checks", "scheme-checks", "redux-workspace-checks", "editor-tree-checks", "workspace-state-checks", "fidelity-checks", "import-stage-checks", "rich-text-check", "public-reader-checks", "real-pdf-check", "guest-route-checks", "guest-signin-checks", "explicit-save-checks", "published-pdf-ui-checks", "trailing-detail-checks", "resume-lock-checks", "google-font-check", "page-design-checks", "date-typography-checks", "block-spacing-checks", "pinned-font-check", "page-break-checks", "transfer-workflow-checks", "import-review-checks", "import-recovery-checks", "vector-font-geometry-checks", "import-measured-size-checks", "import-measured-inset-checks", "import-role-date-checks", "import-row-budget-checks", "import-continuation-checks", "import-spacing-checks","import-font-review-checks",
];
const viteCache = mkdtempSync(join(tmpdir(), "resume-ai-vite-cache-"));
try {
for (const check of suites) {
  if (!/^[a-z-]+$/.test(check)) throw new Error("Invalid check name");
  const dir = mkdtempSync(join(tmpdir(), "resume-ai-ui-"));
  const base = "http://127.0.0.1:" + port;
  const vite = spawn(process.execPath, [
    "node_modules/vite/bin/vite.js", "--host", "127.0.0.1",
    "--port", String(port), "--strictPort",
  ], { stdio: ["ignore", "pipe", "pipe"], env: {
    ...process.env, RESUME_DB: join(dir, "resume.sqlite"), RESUME_VITE_CACHE_DIR: viteCache,
    ...(["guest-signin-checks", "redux-workspace-checks"].includes(check) && {
      VITE_FIREBASE_CONFIG: JSON.stringify({
        apiKey: "synthetic-browser-only", appId: "synthetic-browser-only",
        authDomain: "example.invalid", projectId: "synthetic-browser-only",
      }),
    }),
  } });
  let log = "";
  for (const stream of [vite.stdout, vite.stderr])
    stream.on("data", (chunk) => { log = (log + chunk.toString()).slice(-3000); });
  try {
    let ready = false;
    for (let i = 0; i < 300 && vite.exitCode === null; i++) {
      // Vite's banner may contain ANSI escapes. Readiness is an HTTP check.
      ready = await fetch(base, { signal: AbortSignal.timeout(1000) })
        .then((response) => response.ok, () => false);
      if (ready) break;
      await delay(100);
    }
    if (!ready) throw new Error(log || "Local demo did not start");
    const test = spawn(process.execPath, ["scripts/" + check + ".mjs"], {
      stdio: "inherit", env: { ...process.env, BASE_URL: base },
    });
    const [status, signal] = await once(test, "exit");
    if (status !== 0) throw new Error(check + " failed (" + (signal || status) + ")");
  } finally {
    if (vite.exitCode === null && vite.signalCode === null) {
      const stopped = once(vite, "exit");
      vite.kill();
      await stopped;
    }
    rmSync(dir, { recursive: true, force: true });
  }
}
} finally { rmSync(viteCache, { recursive: true, force: true }); }
