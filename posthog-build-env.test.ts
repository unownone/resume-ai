import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseJsonc, posthogClientDefine, readWranglerVars } from "./posthog-build-env.ts";

const KEY = "phc_test_public_token";
const HOST = "https://eu.i.posthog.com";

function fixture(vars: Record<string, string>, extra: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "posthog-build-env-"));
  writeFileSync(
    join(root, "wrangler.jsonc"),
    `{
      // public client analytics
      "vars": {
        "FIREBASE_PROJECT": "jobos-509314",
        "VITE_POSTHOG_HOST": ${JSON.stringify(vars.VITE_POSTHOG_HOST ?? HOST)},
        "VITE_POSTHOG_KEY": ${JSON.stringify(vars.VITE_POSTHOG_KEY ?? KEY)},
      },
    }\n`,
  );
  for (const [name, contents] of Object.entries(extra)) writeFileSync(join(root, name), contents);
  return root;
}

test("parses Wrangler JSONC vars including URLs and trailing commas", () => {
  const parsed = parseJsonc(`{
    "vars": { "VITE_POSTHOG_HOST": "https://eu.i.posthog.com", },
  }`);
  assert.deepEqual(parsed, { vars: { VITE_POSTHOG_HOST: "https://eu.i.posthog.com" } });
});

test("reads PostHog vars from wrangler.jsonc without dropping other vars", () => {
  const root = fixture({});
  const vars = readWranglerVars(root);
  assert.equal(vars.FIREBASE_PROJECT, "jobos-509314");
  assert.equal(vars.VITE_POSTHOG_KEY, KEY);
  assert.equal(vars.VITE_POSTHOG_HOST, HOST);
});

test("defines Vite client env from Wrangler vars when the build env is unset", () => {
  const define = posthogClientDefine({
    root: fixture({}),
    mode: "production",
    command: "build",
    processEnv: {},
  });
  assert.equal(define["import.meta.env.VITE_POSTHOG_KEY"], JSON.stringify(KEY));
  assert.equal(define["import.meta.env.VITE_POSTHOG_HOST"], JSON.stringify(HOST));
});

test("keeps explicit process.env overrides", () => {
  const define = posthogClientDefine({
    root: fixture({}),
    mode: "production",
    command: "build",
    processEnv: {
      VITE_POSTHOG_KEY: "phc_override",
      VITE_POSTHOG_HOST: "https://override.example",
    },
  });
  assert.deepEqual(define, {});
});

test("keeps .env values instead of Wrangler vars", () => {
  const define = posthogClientDefine({
    root: fixture({}, { ".env": "VITE_POSTHOG_KEY=\nVITE_POSTHOG_HOST=https://eu.i.posthog.com\n" }),
    mode: "production",
    command: "build",
    processEnv: {},
  });
  assert.deepEqual(define, {});
});

test("does not inject Wrangler PostHog vars into the dev server", () => {
  const define = posthogClientDefine({
    root: fixture({}),
    mode: "development",
    command: "serve",
    processEnv: {},
  });
  assert.deepEqual(define, {});
});
