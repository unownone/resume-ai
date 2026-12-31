// Run each check against a fresh, loopback-only fictional workspace.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.env.RESUME_TEST_PORT || 5253);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid local browser test port");
const checks = process.argv.slice(2);
const suites = checks.length ? checks : [
  "first-run-checks", "archive-checks", "ui-checks", "document-writer-checks", "workspace-navigation-checks", "workspace-boot-checks", "workspace-history-checks", "design-workspace-checks", "scheme-checks", "redux-workspace-checks", "editor-tree-checks", "contextual-editor-checks", "workspace-state-checks", "fidelity-checks", "import-stage-checks", "import-review-checks", "import-grouped-review-checks", "import-review-phone-checks", "import-recovery-checks", "pdf-import-review-checks", "import-review-verification-guest-checks", "rich-text-check", "public-reader-checks", "real-pdf-check", "latex-assets-checks", "word-export-checks", "guest-route-checks", "private-template-checks", "job-review-inspector-checks", "review-local-preview-checks", "review-history-scope-checks", "hosted-review-checks", "guest-signin-checks", "explicit-save-checks", "published-pdf-ui-checks", "trailing-detail-checks", "resume-lock-checks", "google-font-check", "page-design-checks", "date-typography-checks", "first-display-checks", "block-spacing-checks", "pinned-font-check", "page-break-checks", "preview-frame-raster-check",
];
const builtRequested=process.env.RESUME_BUILT_UI==="1";
// The mandatory verification job builds dist before running the default
// browser suite; exercise that minified CSS as well as the dev server.
// Local dev-only runs without dist retain their original behavior.
const builtImportSuite="import-grouped-review-built-checks";
const builtLensSuite="review-local-preview-built-checks";
const builtTemplateSuite="public-template-built-checks";
const builtCompactSuite="compact-template-embedded-built-checks";
if(!checks.length&&!builtRequested&&existsSync("dist/index.html"))suites.push(builtImportSuite,builtLensSuite,builtTemplateSuite,builtCompactSuite);
if(builtRequested||suites.includes(builtImportSuite)||suites.includes(builtLensSuite)||suites.includes(builtTemplateSuite)||suites.includes(builtCompactSuite)){
  if(!existsSync("dist/index.html"))throw Error("RESUME_BUILT_UI=1 requires npm run build first (from the same checkout).");
  if(builtRequested&&suites.some(check=>["guest-signin-checks","redux-workspace-checks","workspace-boot-checks","word-export-checks","private-template-checks"].includes(check)))
    throw Error("Built UI mode cannot inject suite-specific VITE_FIREBASE_CONFIG at runtime; run auth-dependent owner suites in development mode.");
}
for (const suite of suites) {
  const built=builtRequested||suite===builtImportSuite||suite===builtLensSuite||suite===builtTemplateSuite||suite===builtCompactSuite;
  const check=suite===builtImportSuite?"import-grouped-review-checks":suite===builtLensSuite?"review-local-preview-checks":suite===builtTemplateSuite?"public-template-checks":suite===builtCompactSuite?"compact-template-embedded-checks":suite;
  if (!/^[a-z-]+$/.test(check)) throw new Error("Invalid check name");
  const dir = mkdtempSync(join(tmpdir(), "resume-ai-ui-"));
  const base = "http://127.0.0.1:" + port;
  const vite = spawn(process.execPath, [
    "node_modules/vite/bin/vite.js", ...(built?["preview"]:[]), "--host", "127.0.0.1",
    "--port", String(port), "--strictPort",
  ], { stdio: ["ignore", "pipe", "pipe"], env: {
    ...process.env, ...(built?{RESUME_BUILT_UI:"1"}:{}), RESUME_DB: join(dir, "resume.sqlite"), RESUME_VITE_CACHE: join(dir, "vite-cache"),
    ...(["first-run-checks", "guest-signin-checks", "redux-workspace-checks", "workspace-boot-checks"].includes(check) && {
      VITE_FIREBASE_CONFIG: JSON.stringify({
        apiKey: "synthetic-browser-only", appId: "synthetic-browser-only",
        authDomain: "example.invalid", projectId: "synthetic-browser-only",
      }),
    }),
  } });
  let log = "";
  let optimizerReadyAtStart=false;
  for (const stream of [vite.stdout, vite.stderr])
    stream.on("data", (chunk) => { log = (log + chunk.toString()).slice(-16000); });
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
    optimizerReadyAtStart=existsSync(join(dir,"vite-cache","deps","_metadata.json"));
    const test = spawn(process.execPath, ["scripts/" + check + ".mjs"], {
      stdio: "inherit", env: { ...process.env, ...(built?{RESUME_BUILT_UI:"1"}:{}), BASE_URL: base },
    });
    const [status, signal] = await once(test, "exit");
    if (status !== 0) {
      // Keep the actual cold server evidence in the runner log before the
      // isolated temporary cache/database is removed. Do not retry.
      console.error("Vite browser runner diagnostics:",JSON.stringify({check,suite,built,optimizerReadyAtStart,optimizerReadyAtFailure:existsSync(join(dir,"vite-cache","deps","_metadata.json"))}));
      if(log.trim()) console.error(log);
      throw new Error(suite + " failed (" + (signal || status) + ")");
    }
  } finally {
    if (vite.exitCode === null && vite.signalCode === null) {
      const stopped = once(vite, "exit");
      vite.kill();
      await stopped;
    }
    rmSync(dir, { recursive: true, force: true });
  }
}
