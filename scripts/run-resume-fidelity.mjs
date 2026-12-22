/** Local test runner. Public sample binaries, extracted text, and renders live outside the repo. */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const [mode, input, output] = process.argv.slice(2);
const env = { ...process.env };
const results = [];
function run(label, command, argv, extra = {}) {
  console.log("\n" + label);
  const child = spawnSync(command, argv, { cwd: repo, env: { ...env, ...extra }, stdio: "inherit" });
  results.push({label, status: child.status ?? 1, error:child.error?.message});
}
function outside(value) {
  const location = resolve(value);
  const relation = relative(repo, location);
  if (!relation || !(relation.startsWith("..") || isAbsolute(relation))) throw Error("Use an output directory outside the repo.");
  return location;
}
const node = process.execPath;
const python = env.PYTHON || "python3";
if (mode === "corpus" && input && output) {
  const dest = outside(output);
  mkdirSync(dest, { recursive:true });
  const sample = env.FIDELITY_SAMPLE ? ["--sample",env.FIDELITY_SAMPLE] : [];
  run("Isolate source pages and stage the PDF import",python,
    ["scripts/prepare-resume-corpus.py",resolve(input),dest,...sample]);
  run("Save and read the exact revision; capture its editor and export",node,
    ["scripts/ci-browser.mjs","fidelity-loop-checks"],{FIDELITY_CORPUS:dest});
  run("Compare all three stages without suppressing failures",python,
    ["scripts/compare-resume-corpus.py",dest,...sample,"--require-render-parity",
      ...(env.FIDELITY_STRICT_PIXELS ? ["--strict-pixels"] : [])]);
  writeFileSync(resolve(dest,"run.json"),JSON.stringify(results,null,2));
} else if (mode === "visual" && input && !output) {
  const dest = outside(input);
  mkdirSync(dest,{recursive:true});
  run("Prepare fictional portrait and decoration fixtures",python,["scripts/prepare-decoration-fixtures.py",dest]);
  if (results.at(-1).status === 0)
    run("Capture the editor and its exact export artifact",node,["scripts/ci-browser.mjs","fidelity-loop-checks"],{FIDELITY_CORPUS:dest});
  if (results.at(-1).status === 0)
    run("Check fonts, clickable links, marks, crop, colors and raster",python,
      ["scripts/check-decoration-fixtures.py",dest,"--require-render-parity",
        ...(env.FIDELITY_STRICT_PIXELS ? ["--strict-pixels"] : [])]);
  writeFileSync(resolve(dest,"run.json"),JSON.stringify(results,null,2));
} else if (mode === "synthetic" && input && !output) {
  const dest = outside(input);
  mkdirSync(dest,{recursive:true});
  run("Capture the synthetic same-revision editor and PDF",node,["scripts/ci-browser.mjs","fidelity-loop-checks"], {FIDELITY_DIR:dest});
  if (results.at(-1).status === 0) {
    run("Create the independently authored synthetic reference",python,["scripts/fidelity-reference.py",dest]);
    if (results.at(-1).status === 0)
      run("Check geometry, text, page breaks and raster overlap",python,["scripts/fidelity-compare.py",dest,"--assert-parity",
        ...(env.FIDELITY_STRICT_PIXELS ? ["--strict-pixels"] : [])]);
  }
  writeFileSync(resolve(dest,"run.json"),JSON.stringify(results,null,2));
} else {
  console.error("Usage: node scripts/run-resume-fidelity.mjs synthetic OUTPUT | visual OUTPUT | corpus INPUT OUTPUT");
  process.exitCode=2;
}
if(results.some(x=>x.status!==0))process.exitCode=1;
