import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { importTemplate, latex, latexZip } from "./index.ts";
import type { ResumeDraft } from "../domain/types.ts";

const draft = {
  design: { font: "Inter", size: 10, gap: 7, margin: 10, color: "#982020", align: "left", paper: "A4" },
  children: [{
    id: "section", type: "section", text: "Experience", children: [{
      id: "bullet", type: "bullet", text: "José reviewed Link A & Link B: 50%.",
      richText: [
        { text: "José", bold: true }, { text: " reviewed ", italic: true },
        { text: "Link A", href: "https://example.com/a?q=1&x=2" }, { text: " & " },
        { text: "Link B", href: "https://example.org/b" }, { text: ": 50%." },
      ],
    }],
  }],
} as Pick<ResumeDraft, "children" | "design">;

test("editable LaTeX preserves runs, safely escapes text, and keeps the design header", () => {
  const output = latex(draft);
  assert.deepEqual(importTemplate(output), draft.design);
  for (const fragment of [
    "\\textbf{José}", "\\textit{ reviewed }",
    "\\href{https://example.com/a?q=1\\&x=2}{Link A}", "\\href{https://example.org/b}{Link B}",
    "\\&", "50\\%", "\\textbullet{}", "a4paper",
  ]) assert.ok(output.includes(fragment), fragment);
});

test("portable LaTeX ZIP is deterministic and only includes declared relative paths", () => {
  const zip = latexZip(draft);
  assert.deepEqual(zip, latexZip(draft));
  const view = new DataView(zip.buffer);
  const decoder = new TextDecoder();
  const files = new Map<string, string>();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const length = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const start = offset + 30 + nameLength;
    files.set(decoder.decode(zip.subarray(offset + 30, start)),
      decoder.decode(zip.subarray(start, start + length)));
    offset = start + length;
  }
  assert.equal(view.getUint32(offset, true), 0x02014b50);
  assert.deepEqual([...files.keys()], ["main.tex", "fonts.json", "README.txt"]);
  const portable = files.get("main.tex")!;
  assert.ok(portable.includes("\\setmainfont{Latin Modern Roman}"));
  assert.deepEqual(importTemplate(portable), draft.design);
  assert.deepEqual(JSON.parse(files.get("fonts.json")!).bundledAssets, []);
  if (process.env.RESUME_NATIVE_LATEX === "1") {
    const directory = mkdtempSync(join(tmpdir(), "resume-ai-latex-"));
    try {
      writeFileSync(join(directory, "project.zip"), zip);
      execFileSync("unzip", ["-q", "project.zip"], { cwd: directory });
      const log = execFileSync("lualatex", ["--no-shell-escape", "-halt-on-error", "-interaction=nonstopmode", "main.tex"],
        { cwd: directory, encoding: "utf8", timeout: 40_000 });
      assert.doesNotMatch(log, /Missing character:/i);
      const text = execFileSync("pdftotext", ["main.pdf", "-"], { cwd: directory, encoding: "utf8" });
      assert.match(text, /José reviewed Link A & Link B: 50%\./);
      const links = execFileSync("pdfinfo", ["-url", "main.pdf"], { cwd: directory, encoding: "utf8" });
      assert.ok(links.includes("https://example.com/a?q=1&x=2"), links);
      assert.ok(links.includes("https://example.org/b"), links);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});
