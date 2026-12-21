import { parseTexProject, readTexZip } from "../packages/latex/project-import.ts";
import type { ResumeNode, RichTextRun } from "../packages/domain/types.ts";

type BrowserFile = Pick<File, "name" | "size" | "arrayBuffer">;
type ReviewRow = {
  sourceId: string;
  kind: "header" | "heading" | "bullet" | "paragraph" | "role";
  date?: { text: string; basis: "explicit-field" };
  runs: Array<Omit<RichTextRun, "href"> & { link?: { href: string; evidence: "explicit-source" } }>;
};
type Options = { entry?: string; additionalFiles?: ReadonlyMap<string, Uint8Array>; signal?: AbortSignal };

export async function prepareTexImport(file: BrowserFile, options: Options = {}) {
  options.signal?.throwIfAborted();
  if (file.size > 24 * 1024 * 1024) throw new Error("TeX project exceeds upload size limit");
  if (!/\.(tex|zip)$/i.test(file.name)) throw new Error("Choose a TeX source or ZIP project");
  const bytes = new Uint8Array(await file.arrayBuffer());
  options.signal?.throwIfAborted();
  const files = /\.zip$/i.test(file.name) ? await readTexZip(bytes) : new Map([[file.name, bytes]]);
  options.signal?.throwIfAborted();
  for (const [filename, value] of options.additionalFiles ?? []) files.set(filename, value);
  const project = parseTexProject(files, options.entry);
  if (!project.entry || project.issues.some((issue) => issue.kind === "missing-content")) {
    return { ...project, evidence: null };
  }
  const rows: ReviewRow[] = [];
  function visit(node: ResumeNode) {
    // List structure is reconstructed from adjacent bullet rows at staging.
    // Its empty wrapper is not a paragraph, but its children still need full validation.
    if (node.type === "list" && !node.text && !node.richText?.length) {
      for (const child of node.children ?? []) visit(child);
      return;
    }
    if (rows.length >= 60) throw new Error("The project exceeds the import review row limit");
    const kind = node.type === "section" ? "heading" :
      node.type === "bullet" || node.type === "header" || node.type === "role" ? node.type : "paragraph";
    const runs: ReviewRow["runs"] = (node.richText ?? [{ text: node.text }]).filter((run) => run.text !== "")
      .map(({ href, ...run }) => href ? { ...run, link: { href, evidence: "explicit-source" as const } } : run);
    if (!runs.length || runs.length > 40 ||
        runs.some((run) => run.text.length > 2000 || (run.link?.href.length ?? 0) > 2048)) {
      throw new Error("A TeX section exceeds the import review text limit");
    }
    rows.push({ sourceId: node.id, kind, runs, ...(kind==="role" && node.dates ? {date:{text:node.dates,basis:"explicit-field" as const}} : {}) });
    for (const child of node.children ?? []) visit(child);
  }
  for (const node of project.nodes) visit(node);
  if (!rows.length) throw new Error("No supported TeX content was found");
  return { ...project, evidence: { format: "latex" as const, rows } };
}
