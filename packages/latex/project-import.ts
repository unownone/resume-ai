import { compoundDialect, parsePortableSectionSource, portableRoleDialect, portableSectionDialect } from "./portable-section-source.ts";
import { safeHref } from "../domain/rich-text.ts";
import type { ResumeNode, ResumeNodeType, RichTextRun } from "../domain/types.ts";

export interface TexProjectIssue {
  kind: "missing-content" | "missing-asset" | "unsupported";
  file: string;
  line: number;
  message: string;
  path?: string;
}

const decoder = new TextDecoder("utf-8", { fatal: true });
const LIMIT = 24 * 1024 * 1024;
const FILES = 128;

function safePath(path: string) {
  if (!path || path.length > 300 || /[\\:\x00-\x1f\x7f]/.test(path) ||
      path.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("Unsafe TeX project path");
  }
  return path;
}

export function parseTexProject(files: ReadonlyMap<string, Uint8Array>, requested?: string) {
  if (!files.size || files.size > FILES) throw new Error("Invalid TeX project file count");
  let size = 0;
  const sources = new Map<string, string>();
  for (const [filename, bytes] of files) {
    safePath(filename);
    size += bytes.byteLength;
    if (size > LIMIT) throw new Error("TeX project exceeds size limit");
    if (/\.tex$/i.test(filename)) {
      if (bytes.byteLength > 512 * 1024) throw new Error("TeX source exceeds size limit");
      sources.set(filename, decoder.decode(bytes).replace(/(^|[^\\])%[^\r\n]*/g, "$1"));
    }
  }
  const entries = [...sources].filter(([, text]) => /\\begin\s*\{document\}/.test(text)).map(([path]) => path).sort();
  if (requested && !entries.includes(requested)) throw new Error("Invalid TeX document entry");
  const entry = requested ?? (entries.length === 1 ? entries[0] : undefined);
  const nodes: ResumeNode[] = [];
  const issues: TexProjectIssue[] = [];
  if (!entry) return { entries, nodes, issues };
  const editableSource=decoder.decode(files.get(entry));
  if (editableSource.split(/\r?\n/u,8).some(line=>line===compoundDialect||line===portableRoleDialect||line===portableSectionDialect)) {
    const recovered=parsePortableSectionSource(editableSource,files.has("assets/portrait.jpg"));
    if(recovered) {
      if(editableSource.includes(String.raw`\includegraphics[width=22mm,height=26mm,keepaspectratio]{assets/portrait.jpg}`))
        issues.push({kind:"unsupported",file:entry,line:editableSource.split("\\includegraphics")[0].split("\n").length,message:"Graphic found; photo not automatically applied",path:"assets/portrait.jpg"});
      return {entries,entry,nodes:recovered,issues};
    }
    issues.push({kind:"unsupported", file:entry, line:2, message:"Portable source no longer matches the section/list dialect; using general TeX review."});
  }
  const active = new Set<string>();
  let expanded = 0;
  let section: ResumeNode | undefined;
  const emit = (type: ResumeNodeType, richText: RichTextRun[]) => {
    const first = richText.findIndex((run) => run.text.trim() !== "");
    if (first === -1) return;
    // Keep extracted text and run text in sync. The staging API joins runs,
    // so a TeX command's delimiter space must not survive at the block edge.
    richText = richText.slice(first, richText.findLastIndex((run) => run.text.trim() !== "") + 1);
    richText[0] = { ...richText[0], text: richText[0].text.trimStart() };
    const last = richText.length - 1;
    richText[last] = { ...richText[last], text: richText[last].text.trimEnd() };
    const text = richText.map((run) => run.text).join("");
    if (expandedNodes >= 2000) throw new Error("Too many imported blocks");
    const node: ResumeNode = { id: "tex-" + (expandedNodes++), type, text, richText };
    if (type === "section") { section = node; nodes.push(node); }
    else if (section) (section.children ??= []).push(node);
    else nodes.push(node);
  };
  let expandedNodes = 0;
  function visit(file: string, bodyOnly: boolean) {
    if (active.has(file)) throw new Error("Cyclic TeX inputs");
    if (active.size > 16) throw new Error("TeX input nesting exceeds limit");
    const source = sources.get(file)!;
    expanded += source.length;
    if (expanded > LIMIT || issues.length > 2000) throw new Error("TeX expansion exceeds limit");
    active.add(file);
    const start = bodyOnly ? /\\begin\s*\{document\}/.exec(source)! : null;
    const end = bodyOnly ? source.indexOf("\\end{document}", start!.index) : -1;
    if (bodyOnly && end < 0) throw new Error("TeX document is missing its closing boundary");
    const offset = start ? start.index + start[0].length : 0;
    const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/") + 1) : "";
    function report(index: number, kind: TexProjectIssue["kind"], message: string, path?: string) {
      const line = source.slice(0, index).split("\n").length;
      issues.push({ kind, file, line, message, ...(path ? { path } : {}) });
      if (issues.length > 2000) throw new Error("Too many TeX import issues");
    }
    function resolve(name: string, suffixes: readonly string[]) {
      while (name.startsWith("./")) name = name.slice(2);
      safePath(name);
      return suffixes.map((suffix) => dir + name + suffix).find((candidate) => files.has(candidate));
    }
    if (bodyOnly) {
      for (const dependency of source.slice(0, offset).matchAll(/\\(documentclass|usepackage|setmainfont)\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g)) {
        const [, command, argument] = dependency;
        for (const name of argument.split(",").map((value) => value.trim())) {
          const builtin = command === "documentclass" ? /^(article|report|book)$/ : /^(fontspec|hyperref|xcolor|graphicx|geometry|enumitem|parskip|titlesec|array|fancyhdr)$/;
          if (command !== "setmainfont" && builtin.test(name)) continue;
          const suffixes = command === "documentclass" ? ["", ".cls"] : command === "usepackage" ? ["", ".sty"] : ["", ".otf", ".ttf"];
          const found = resolve(name, suffixes);
          report(dependency.index!, found ? "unsupported" : "missing-asset",
            found ? "Local dependency found; it is never executed" : "Dependency not found; review the proposed substitution", name);
        }
      }
    }
    const body = source.slice(offset, end < 0 ? source.length : end);
    const token = /\\([a-zA-Z]+\*?|[^a-zA-Z])(?:\s*\[[^\]\r\n]*\])?(?:[ \t]*\{([^{}]*)\})?(?:[ \t]*\{([^{}]*)\})?|\n[ \t]*\n|[^\\\n]+|\n/g;
    let runs: RichTextRun[] = [];
    let kind: ResumeNodeType = "paragraph";
    const flush = () => { emit(kind, runs); runs = []; kind = "paragraph"; };
    for (const match of body.matchAll(token)) {
      const [whole, cmd, a, b] = match;
      const index = offset + match.index!;
      if (!cmd) {
        if (whole.trim() === "" && whole.includes("\n") && whole.indexOf("\n") !== whole.lastIndexOf("\n")) flush();
        else runs.push({ text: whole.replace(/\s+/g, " ") });
      } else if (cmd === "input" || cmd === "include") {
        flush();
        const path = a && resolve(a, ["", ".tex"]);
        if (!path || !sources.has(path)) report(index, "missing-content", "Referenced TeX content was not imported", a);
        else visit(path, false);
      } else if (cmd === "includegraphics") {
        const path = a && resolve(a, ["", ".png", ".jpg", ".jpeg", ".pdf"]);
        report(index, path ? "unsupported" : "missing-asset",
          path ? "Graphic found; photo not automatically applied" : (a ?? "Graphic") + " missing · photo omitted", path || a);
      } else if (/^(section|subsection|paragraph)\*?$/.test(cmd) && a !== undefined) {
        flush(); emit(cmd.startsWith("sub") ? "subtitle" : "section", [{ text: a }]);
      } else if (cmd === "item" || cmd === "par") {
        flush();
        if (cmd === "item") { kind = "bullet"; if (a) runs.push({ text: a }); }
      } else if (/^(begin|end)$/.test(cmd) && /^(itemize|enumerate|description|center|flushleft)$/.test(a ?? "")) {
        flush();
      } else if (/^(textbf|textit|emph|underline)$/.test(cmd) && a !== undefined) {
        runs.push({ text: a, ...(cmd === "textbf" ? { bold: true } : cmd === "underline" ? { underline: true } : { italic: true }) });
      } else if (/^(href|url)$/.test(cmd) && a !== undefined) {
        // Undo only the punctuation escapes emitted by the portable writer,
        // then validate the reconstructed destination. Never expand TeX macros.
        const href = safeHref(a.replace(/\\([%#&_])/gu, "$1"));
        if (href) runs.push({ text: b ?? a, href });
        else { report(index, "unsupported", "Unsafe or relative link omitted"); runs.push({ text: b ?? a }); }
      } else if (/^[%$#&_{}]$/.test(cmd)) {
        runs.push({ text: cmd });
      } else {
        report(index, "unsupported", "Unsupported TeX command: " + cmd);
        if (a) runs.push({ text: a });
        if (b) runs.push({ text: b });
      }
    }
    flush();
    active.delete(file);
  }
  visit(entry, true);
  return { entries, entry, nodes, issues };
}

/** Read a bounded UTF-8 ZIP in memory. Only stored/deflated regular files. */
export async function readTexZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  if (bytes.length < 22 || bytes.length > LIMIT) throw new Error("Invalid ZIP size");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (n: number) => view.getUint16(n, true);
  const u32 = (n: number) => view.getUint32(n, true);
  const invalid = () => { throw new Error("Unsupported or malformed TeX ZIP"); };
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) &&
         (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < 0 || end < bytes.length - 65557) return invalid();
  const count = u16(end + 10);
  const central = u32(end + 16);
  if (!count || count > FILES || u16(end + 4) || u16(end + 6) ||
      u16(end + 8) !== count || central + u32(end + 12) !== end) return invalid();
  const seen = new Set<string>();
  const metadata: { path: string; offset: number; header: number; compressed: number; size: number; method: number; crc: number }[] = [];
  let total = 0;
  let cursor = central;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50) return invalid();
    const flags = u16(cursor + 8), method = u16(cursor + 10);
    const crc = u32(cursor + 16), compressed = u32(cursor + 20), size = u32(cursor + 24);
    const length = u16(cursor + 28), extra = u16(cursor + 30), comment = u16(cursor + 32);
    const header = u32(cursor + 42), mode = (u32(cursor + 38) >>> 16) & 0xf000;
    if (u16(cursor + 34) || flags & ~0x808 || (method !== 0 && method !== 8) ||
        (mode && mode !== 0x8000 && mode !== 0x4000) || cursor + 46 + length + extra + comment > end ||
        header + 30 > central || u32(header) !== 0x04034b50 || u16(header + 6) !== flags ||
        u16(header + 8) !== method) return invalid();
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + length));
    const dir = name.endsWith("/");
    const path = safePath(dir ? name.slice(0, -1) : name);
    const offset = header + 30 + u16(header + 26) + u16(header + 28);
    if (seen.has(path.normalize("NFC").toLowerCase()) || (dir ? mode === 0x8000 : mode === 0x4000) ||
        offset + compressed > central || decoder.decode(bytes.subarray(header + 30, header + 30 + u16(header + 26))) !== name ||
        (dir && size !== 0) || (method === 0 && compressed !== size)) return invalid();
    seen.add(path.normalize("NFC").toLowerCase());
    total += size;
    if (total > LIMIT || size > Math.max(1024 * 1024, compressed * 200)) return invalid();
    metadata.push({ path: name, offset, header, compressed, size, method, crc });
    cursor += 46 + length + extra + comment;
  }
  if (cursor !== end) return invalid();
  metadata.sort((a, b) => a.header - b.header);
  for (let i = 1; i < metadata.length; i++) {
    if (metadata[i - 1].offset + metadata[i - 1].compressed > metadata[i].header) return invalid();
  }
  const files = new Map<string, Uint8Array>();
  for (const item of metadata) {
    if (item.path.endsWith("/")) continue;
    const packed = bytes.slice(item.offset, item.offset + item.compressed);
    let data = packed;
    if (item.method === 8) {
      const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      data = new Uint8Array(item.size);
      let written = 0;
      try {
        for (;;) {
          const result = await reader.read();
          if (result.done) break;
          if (written + result.value.length > data.length) return invalid();
          data.set(result.value, written);
          written += result.value.length;
        }
        if (written !== data.length) return invalid();
      } finally {
        await reader.cancel();
      }
    }
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    if ((~crc >>> 0) !== item.crc) return invalid();
    files.set(item.path, data);
  }
  return files;
}
