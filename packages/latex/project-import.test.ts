import test from "node:test";
import assert from "node:assert/strict";
import { parseTexProject, readTexZip } from "./project-import.ts";
const files = (entries: Record<string, string>) => new Map(Object.entries(entries).map(([path, source]) => [path, new TextEncoder().encode(source)]));
const main = String.raw`\documentclass{article}
\begin{document}
\section{Experience}
\input{roles}
\includegraphics{avatar.png}
\end{document}`;

test("nested project imports included rich list content and reports missing assets", () => {
  const project = files({ "nested/main.tex": main, "nested/roles.tex": String.raw`\begin{itemize}
\item Built \textbf{systems} with \href{https://example.com}{links}.
\end{itemize}` });
  const result = parseTexProject(project);
  assert.equal(result.entry, "nested/main.tex");
  const bullet = result.nodes[0].children![0];
  assert.equal(bullet.type, "bullet");
  assert.equal(bullet.text, "Built systems with links.");
  assert.equal(bullet.richText?.map((run) => run.text).join(""), bullet.text);
  assert.ok(bullet.richText?.some((run) => run.bold && run.text === "systems"));
  assert.ok(bullet.richText?.some((run) => run.href === "https://example.com"));
  assert.equal(result.issues[0].kind, "missing-asset");
  assert.match(result.issues[0].message, /avatar\.png missing · photo omitted/);
});

test("requires selecting ambiguous entry and reports missing source by line", () => {
  const project = files({ "a.tex": main, "b.tex": main });
  assert.equal(parseTexProject(project).entry, undefined);
  const result = parseTexProject(project, "b.tex");
  assert.equal(result.issues[0].kind, "missing-content");
  assert.equal(result.issues[0].line, 4);
});

test("rejects input cycles and unsafe paths without looking outside the project", () => {
  assert.throws(() => parseTexProject(files({ "main.tex": main, "roles.tex": "\\input{roles}" })), /cycle|cyclic/i);
  assert.throws(() => parseTexProject(files({ "main.tex": main, "../roles.tex": "" })), /unsafe/i);
  assert.throws(() => parseTexProject(files({ "main.tex": main.replace("{roles}", "{../roles}") })), /unsafe/i);
});

test("rejects incomplete ZIP before extraction", async () => {
  await assert.rejects(readTexZip(new Uint8Array(22)), /ZIP/);
});

function storedZip(name: string, body: string, mode = 0x8000) {
  const encoder = new TextEncoder();
  const n = encoder.encode(name);
  const b = encoder.encode(body);
  const central = 30 + n.length + b.length;
  const end = central + 46 + n.length;
  const bytes = new Uint8Array(end + 22);
  const view = new DataView(bytes.buffer);
  const p16 = (p: number, v: number) => view.setUint16(p, v, true);
  const p32 = (p: number, v: number) => view.setUint32(p, v, true);
  let crc = 0xffffffff;
  for (const byte of b) {
    crc ^= byte;
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  p32(0, 0x04034b50); p16(4, 20); p32(14, ~crc);
  p32(18, b.length); p32(22, b.length); p16(26, n.length);
  bytes.set(n, 30); bytes.set(b, 30 + n.length);
  p32(central, 0x02014b50); p16(central + 4, 0x0314); p16(central + 6, 20);
  p32(central + 16, ~crc); p32(central + 20, b.length); p32(central + 24, b.length);
  p16(central + 28, n.length); p32(central + 38, mode << 16); bytes.set(n, central + 46);
  p32(end, 0x06054b50); p16(end + 8, 1); p16(end + 10, 1);
  p32(end + 12, end - central); p32(end + 16, central);
  return bytes;
}

test("reads authored archive and validates entry type and path", async () => {
  const archive = await readTexZip(storedZip("nested/resume.tex", main));
  assert.equal(parseTexProject(archive).entry, "nested/resume.tex");
  await assert.rejects(readTexZip(storedZip("../resume.tex", main)), /path/);
  await assert.rejects(readTexZip(storedZip("resume.tex", main, 0xa000)), /ZIP/);
});


test("reimport restores standard URL punctuation escapes but discards unsafe targets", () => {
  const source = String.raw`\documentclass{article}
\begin{document}
\href{https://example.test/a\_b?q=1\&x=\%20\#notes}{valid}
\href{https://example.test/a\bad}{unknown}
\href{javascript:alert(1)}{script}
\href{https://example.test/\%0a}{control}
\end{document}`;
  const parsed = parseTexProject(files({"main.tex": source}));
  const runs = parsed.nodes.flatMap(n=>n.richText ?? []);
  assert.deepEqual(runs.flatMap(r=>r.href?[r.href]:[]),["https://example.test/a_b?q=1&x=%20#notes"]);
  assert.equal(parsed.issues.filter(x=>x.message==="Unsafe or relative link omitted").length,3);
});
