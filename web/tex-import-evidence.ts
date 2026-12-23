import { IMPORT_LIMITS } from "../packages/domain/import-limits.ts";
import { parseTexProject, readTexZip, texPathKey, type TexProjectIssue } from "../packages/latex/project-import.ts";
import type { ResumeNode, RichTextRun } from "../packages/domain/types.ts";

type BrowserFile = Pick<File, "name" | "size" | "arrayBuffer">;
type ReviewRow = {
  sourceId: string;
  kind: "header" | "heading" | "experience-heading" | "employer" | "role" | "bullet" | "paragraph";
  date?: { text: string; basis: "explicit-field" };
  detail?: {text:string;basis:"separate-right-aligned-cell"};
  runs: Array<Omit<RichTextRun, "href"> & { link?: { href: string; evidence: "explicit-source" } }>;
};
type Options = { entry?: string; additionalFiles?: ReadonlyMap<string, Uint8Array>; signal?: AbortSignal };

/** Browser file inputs provide only a basename. Map a unique unresolved
 * dependency to its exact archive-relative location, never guessing where an
 * ambiguous name belongs. A manually provided safe relative path is allowed. */
export function resolveTexRecoveryPath(filename: string, issues: readonly TexProjectIssue[]) {
  texPathKey(filename);
  const candidates = [...new Set(issues.filter(issue => issue.kind !== "unsupported" && issue.path)
    .map(issue => issue.path!))];
  const exact = candidates.find(path => path === filename);
  if (exact || filename.includes("/")) return filename;
  const matches = candidates.filter(path => path.split("/").at(-1) === filename);
  if (matches.length > 1) throw Error("Ambiguous TeX recovery file; specify its relative project path: " + filename);
  return matches[0] ?? filename;
}


export async function prepareTexImport(file: BrowserFile, options: Options = {}) {
  options.signal?.throwIfAborted();
  if (file.size > 24 * 1024 * 1024) throw new Error("TeX project exceeds upload size limit");
  if (!/\.(tex|zip)$/i.test(file.name)) throw new Error("Choose a TeX source or ZIP project");
  const bytes = new Uint8Array(await file.arrayBuffer());
  options.signal?.throwIfAborted();
  const files = /\.zip$/i.test(file.name) ? await readTexZip(bytes, options.signal) : new Map([[file.name, bytes]]);
  options.signal?.throwIfAborted();
  const pathKeys = new Set([...files.keys()].map(texPathKey));
  for (const [filename, value] of options.additionalFiles ?? []) {
    const key = texPathKey(filename);
    if (pathKeys.has(key)) throw Error("Duplicate TeX recovery path: " + filename);
    pathKeys.add(key);
    files.set(filename, value);
  }
  const project = parseTexProject(files, options.entry);
  if (!project.entry || project.issues.some((issue) => issue.kind === "missing-content")) {
    return { ...project, evidence: null };
  }
  const rows: ReviewRow[] = [];
  let totalText=0;
  function visit(node: ResumeNode) {
    if (rows.length >= IMPORT_LIMITS.rows) throw new Error("The project exceeds the import review row limit");
    const kind = node.type === "section" ? (node.kind==="experience"?"experience-heading":"heading") :
      node.type === "experience" ? "employer" :
      node.type === "bullet" || node.type === "header" || node.type === "role" ? node.type : "paragraph";
    const runs: ReviewRow["runs"] = (node.richText ?? [{ text: node.text }]).filter((run) => run.text !== "")
      .map(({ href, ...run }) => href ? { ...run, link: { href, evidence: "explicit-source" as const } } : run);
    if (!runs.length || runs.length > IMPORT_LIMITS.runsPerRow ||
        runs.some((run) => run.text.length > 2000 || (run.link?.href.length ?? 0) > 2048)) {
      throw new Error("A TeX section exceeds the import review text limit");
    }
    if(node.dates&&node.dates.length>150)throw Error("A TeX date field exceeds the import review text limit");
    const length=runs.reduce((n,r)=>n+r.text.length+(r.link?.href.length??0),(node.dates?.length??0)+(node.trailingDetail?node.trailingDetail.text.length+1:0));
    if(length>IMPORT_LIMITS.rowText||(totalText+=length)>IMPORT_LIMITS.totalText)throw Error("The project exceeds the import review text budget");
    rows.push({ sourceId: node.id, kind, runs, ...(node.dates?{date:{text:node.dates,basis:"explicit-field" as const}}:{}),...(node.trailingDetail?{detail:{text:node.trailingDetail.text,basis:"separate-right-aligned-cell" as const}}:{}) });
    for (const child of node.children ?? []) visit(child);
  }
  for (const node of project.nodes) visit(node);
  if (!rows.length) throw new Error("No supported TeX content was found");
  return { ...project, evidence: { format: "latex" as const, rows } };
}
