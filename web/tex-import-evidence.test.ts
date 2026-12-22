import assert from "node:assert/strict";
import test from "node:test";
import { prepareTexImport } from "./tex-import-evidence.ts";

const encoder = new TextEncoder();
function loose(text: string, name = "main.tex") {
  const bytes = encoder.encode(text);
  return { name, size: bytes.length, arrayBuffer: async () => bytes.buffer };
}
const doc = (body: string) => "\\begin{document}\n" + body + "\n\\end{document}";

test("missing content blocks staging; explicitly added assets can be retried without inventing dates", async () => {
  const file = loose(doc("\\section{Work}\n\\input{roles}\n\\includegraphics{avatar.png}"));
  assert.equal((await prepareTexImport(file)).evidence, null);
  const result = await prepareTexImport(file, { additionalFiles: new Map([
    ["roles.tex", encoder.encode("\\item See \\href{https://example.com}{portfolio}, 2022–2024")],
  ]) });
  assert.deepEqual(result.evidence?.rows.map((row) => row.kind), ["heading", "bullet"]);
  assert.deepEqual(result.evidence?.rows[1].runs.find((run) => run.link)?.link,
    { href: "https://example.com", evidence: "explicit-source" });
  assert.equal(result.evidence?.rows[1].runs.map((run) => run.text).join(""), "See portfolio, 2022–2024");
  assert.equal("date" in result.evidence!.rows[1], false);
  assert.equal(result.issues[0].kind, "missing-asset");
});
test("aborted reads cannot stage their late output", async () => {
  const controller = new AbortController();
  const expected = loose(doc("Plain text"));
  const file = { ...expected, async arrayBuffer() {
    const bytes = await expected.arrayBuffer();
    controller.abort();
    return bytes;
  } };
  await assert.rejects(prepareTexImport(file, { signal: controller.signal }), /abort/i);
});
test("multiple entry files require explicit selection", async () => {
  const result = await prepareTexImport(loose(doc("Main")), {
    additionalFiles: new Map([["alternate.tex", encoder.encode(doc("Alternative"))]]),
  });
  assert.equal(result.evidence, null);
  assert.deepEqual(result.entries, ["alternate.tex", "main.tex"]);
});
test("overflow refuses staging rather than silently dropping rows", async () => {
  const body = Array.from({ length: 61 }, (_, i) => "Line " + i).join("\n\n");
  await assert.rejects(prepareTexImport(loose(doc(body))), /row limit/);
});
