import { z } from "zod";
import { IMPORT_LIMITS } from "../packages/domain/import-limits.ts";
import { safeHref,hasLinkedInlineSpaceContext } from "../packages/domain/rich-text.ts";
import { id, resumeFont, safeLink } from "./resume-contract.ts";
import {trailingDetailMax} from "../packages/domain/trailing-detail.ts";
import { validateExperienceTree } from "../packages/domain/experience.ts";
import type { ResumeNode, RichTextRun } from "../packages/domain/types.ts";

const evidenceRun = z.strictObject({
  text: z.string().min(1).max(2000),
  color: z.string().regex(/^#[0-9a-f]{6}$/iu).optional(),
  sizePt: z.number().min(6).max(60).optional(),
  spacePt: z.number().min(1).max(120).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  link: z.strictObject({
    href: z.string().max(2048),
    evidence: z.enum(["explicit-source", "exact-annotation-span", "ambiguous"]),
  }).optional(),
}).refine(r=>r.spacePt===undefined||(r.text===" "&&r.color===undefined&&r.sizePt===undefined&&!r.bold&&!r.italic&&!r.underline&&!r.strike),"Explicit inline spacing must be a plain single space.");
const dateEvidence = z.strictObject({
  text: z.string().min(1).max(150),
  basis: z.enum(["explicit-field", "separate-right-aligned-cell", "ambiguous"]),
});
const detailEvidence = z.strictObject({
  text: z.string().trim().min(1).max(trailingDetailMax).regex(/^[^\u0000-\u001f\u007f-\u009f]+$/u),
  href: z.string().max(2048).refine((value) => !!safeHref(value) && safeLink(value), "Unsupported link URL.").optional(),
  basis: z.literal("separate-right-aligned-cell"),
});
const row = z.strictObject({
  sourceId: id,
  page: z.number().int().min(1).max(1000).optional(),
  kind: z.enum(["header", "contact", "heading", "experience-heading", "employer", "role", "bullet", "paragraph"]),
  runs: z.array(evidenceRun).min(1).max(IMPORT_LIMITS.runsPerRow),
  date: dateEvidence.optional(),
  detail:detailEvidence.optional(),
  observedFont: z.string().trim().min(1).max(150).optional(),
}).superRefine((value,ctx)=>{
  const linked=value.runs.map(r=>({text:r.text,spacePt:r.spacePt,href:r.link?.href}));
  for(const [i,r] of value.runs.entries()){
    if(r.spacePt!==undefined&&r.link&&(!hasLinkedInlineSpaceContext(linked,i)||[value.runs[i-1],r,value.runs[i+1]].some(s=>!s?.link||s.link.evidence==="ambiguous"||safeHref(s.link.href)!==s.link.href||!safeLink(s.link.href))))ctx.addIssue({code:"custom",path:["runs",i],message:"Fixed linked spaces require exact visible same-target source label evidence."});
  }
  if(value.detail&&(value.kind!=="paragraph"||value.date||!value.runs.some(r=>r.text.trim())))ctx.addIssue({code:"custom",path:["detail"],message:"A reviewed right-side detail belongs to an undated nonempty paragraph."});
});
export const importEvidence = {
  format: z.enum(["pdf", "docx", "latex", "other"]),
  rows: z.array(row).min(1).max(IMPORT_LIMITS.rows).superRefine((rows, ctx) => {
    const seen = new Set<string>();
    let total = 0;
    for (const [index, value] of rows.entries()) {
      const length = value.runs.reduce((sum, run) => sum + run.text.length + (run.link?.href.length ?? 0),
        (value.date ? value.date.text.length + 1 : 0)+(value.detail?value.detail.text.length+(value.detail.href?.length??0)+1:0));
      total += length;
      if (seen.has(value.sourceId))
        ctx.addIssue({ code: "custom", path: [index, "sourceId"], message: "Evidence IDs must be unique." });
      if (length > IMPORT_LIMITS.rowText)
        ctx.addIssue({ code: "custom", path: [index, "runs"], message: "Evidence row exceeds its size budget." });
      seen.add(value.sourceId);
    }
    if (total > IMPORT_LIMITS.totalText)
      ctx.addIssue({ code: "custom", message: "Evidence exceeds its size budget." });
  }),
};
export type ImportEvidence = z.infer<z.ZodObject<typeof importEvidence>>;
type EvidenceWarning = "link_unconfirmed" | "link_unsupported" | "date_unconfirmed" |
  "date_without_role" | "observed_font_not_in_catalog" | "observed_font_not_verified" |
  "employer_group_unconfirmed" | "role_group_unconfirmed" | "experience_hierarchy_unconfirmed";

const dateRange = /(?:19|20)\d{2}\s*(?:[-–—]|\bto\b)\s*(?:(?:[\p{L}]{3,12}\.?\s+)?(?:19|20)\d{2}|present|current|now)\s*\)?$/iu;
export type ImportWarning = { sourceId: string; blockId: string; page?: number; code: EvidenceWarning; runIndex?: number };

export function stageImport({ format, rows }: ImportEvidence) {
  if (rows.length > IMPORT_LIMITS.rows) throw Error("Evidence exceeds the "+IMPORT_LIMITS.rows+"-row staging limit.");
  const children: ResumeNode[] = [];
  const warnings: ImportWarning[] = [];
  const provenance: { sourceId: string; blockId: string; page?: number; observedFont?: string }[] = [];
  let section: ResumeNode | undefined, employer: ResumeNode | undefined, role: ResumeNode | undefined;
  let list: ResumeNode | undefined, listOwner: ResumeNode | undefined;
  for (const [index, entry] of rows.entries()) {
    const { sourceId, page, kind, date, detail, observedFont } = entry;
    const blockId = `import-row-${index + 1}`;
    const location = { sourceId, blockId, ...(page === undefined ? {} : { page }) };
    const warn = (code: EvidenceWarning, runIndex?: number) =>
      warnings.push({ ...location, code, ...(runIndex === undefined ? {} : { runIndex }) });
    provenance.push({ ...location, ...(observedFont === undefined ? {} : { observedFont }) });
    const runs: RichTextRun[] = entry.runs.map(({ link, ...run }, runIndex) => {
      if (link?.evidence === "ambiguous") warn("link_unconfirmed", runIndex);
      else if (link && (!safeLink(link.href) || safeHref(link.href) !== link.href)) warn("link_unsupported", runIndex);
      else if (link) return { ...run, href: link.href };
      return run;
    });
    const node: ResumeNode = {
      id: blockId, type: kind === "heading" || kind === "experience-heading" ? "section" :
        kind === "employer" ? "experience" : kind,
      text: runs.map((run) => run.text).join(""), richText: runs,
    };
    if(detail){
      if(kind!=="paragraph"||date||!node.text.trim()||!detailEvidence.safeParse(detail).success)throw Error("Invalid reviewed right-aligned detail.");
      node.trailingDetail={text:detail.text,...(detail.href?{href:detail.href}:{})};
    }
    if (observedFont)
      warn(resumeFont.safeParse(observedFont).success ? "observed_font_not_verified" : "observed_font_not_in_catalog");
    if (date) {
      if ((node.type === "role" || node.type === "experience") && date.basis !== "ambiguous" && !node.text.includes(date.text)) node.dates = date.text;
      else {
        warn(node.type === "role" || node.type === "experience" ? "date_unconfirmed" : "date_without_role");
        if (!node.text.includes(date.text)) {
          const suffix = " " + date.text;
          // Retain the extracted wording until the date association is confirmed.
          node.text += suffix;
          runs.push({ text: suffix });
        }
      }
    } else if (node.type === "role" && dateRange.test(node.text)) warn("date_unconfirmed");

    if (kind !== "bullet") list = listOwner = undefined;
    if (kind === "header" || kind === "contact") {
      children.push(node);
      section = employer = role = undefined;
    } else if (node.type === "section") {
      if (kind === "experience-heading") node.kind = "experience";
      node.children = [];
      children.push(node);
      section = node;
      employer = role = undefined;
    } else if (node.type === "experience") {
      if (section?.kind !== "experience") warn("employer_group_unconfirmed");
      node.children = [];
      (section ? section.children! : children).push(node);
      employer = node;
      role = undefined;
    } else if (node.type === "role") {
      if (!employer) warn("role_group_unconfirmed");
      node.children = [];
      (employer?.children ?? section?.children ?? children).push(node);
      role = node;
    } else if (node.type === "bullet") {
      const owner = role ?? employer ?? section;
      if (!list || owner !== listOwner) {
        list = { id: `import-list-${index + 1}`, type: "list", text: "", children: [] };
        (owner?.children ?? children).push(list);
        listOwner = owner;
      }
      list.children!.push(node);
    } else {
      (role?.children ?? employer?.children ?? section?.children ?? children).push(node);
    }
  }
  for (const node of children) {
    if (node.type !== "section") continue;
    try {
      validateExperienceTree([node]);
    } catch {
      // Do not fabricate an employer or turn prose into bullets to satisfy a schema.
      delete node.kind;
      for (const child of node.children ?? []) {
        if (child.type === "experience") child.type = "subtitle";
      }
      const location = provenance.find((item) => item.blockId === node.id)!;
      warnings.push({ sourceId: location.sourceId, blockId: node.id,
        ...(location.page === undefined ? {} : { page: location.page }),
        code: "experience_hierarchy_unconfirmed" });
    }
  }
  return { schemaVersion: 1, format, status: "unverified_candidate", children, warnings, provenance };
}
