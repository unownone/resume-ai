import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dashboardImportAccept,
  dashboardImportError,
} from "./workspace-import-files.ts";

test("dashboard picker allows only files supported by the actual review parser", () => {
  for (const name of [
    "resume.PDF",
    "resume.TeX",
    "project.zip",
    "evidence.JSON",
  ]) {
    assert.equal(dashboardImportError({ name, size: 1 }), undefined);
    assert.ok(
      dashboardImportAccept.includes(
        "." + name.split(".").at(-1)!.toLowerCase(),
      ),
    );
  }
  for (const name of [
    "resume.docx",
    "resume.DOC",
    "resume.txt",
    "resume.pdf.exe",
    "resume",
    ".exe",
  ])
    assert.ok(dashboardImportError({ name, size: 1 }), name);
  assert.match(
    dashboardImportError({ name: "resume.docx", size: 1 })!,
    /evidence JSON/,
  );
  assert.doesNotMatch(dashboardImportAccept, /docx?/u);
});
test("dashboard picker refuses empty or over-limit files before opening review", () => {
  assert.ok(dashboardImportError());
  assert.ok(dashboardImportError({ name: "resume.pdf", size: 0 }));
  for (const [extension, limit] of [
    ["pdf", 12 * 1024 ** 2],
    ["tex", 24 * 1024 ** 2],
    ["zip", 24 * 1024 ** 2],
    ["json", 500_000],
  ] as const) {
    assert.equal(
      dashboardImportError({ name: "resume." + extension, size: limit }),
      undefined,
    );
    assert.ok(
      dashboardImportError({ name: "resume." + extension, size: limit + 1 }),
    );
  }
});
