import {applicableEditableFlowPlan} from "./flow-layout.ts";
import type { PaperSize, ResumeDraft, ResumeNode } from "./types.ts";
import {resolveTrailingDetailTypography} from "./trailing-detail.ts";
import { plainInlineText, richTextForNode } from "./rich-text.ts";

export type ResumeExportFormat = "pdf" | "docx" | "latex";
export interface ResumeExportOptions {
  format: ResumeExportFormat;
  /** undefined selects all visible sections; [] selects no sections. */
  sectionIds?: readonly string[];
  includeContact: boolean;
  includeLinks: boolean;
  includeImages: boolean;
  paper?: PaperSize;
  filename?: string;
}
export const resumeExportFormats = {
  pdf: { extension: "pdf", mime: "application/pdf" },
  docx: { extension: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  latex: { extension: "zip", mime: "application/zip" },
} as const;

export function resumeExportFilename(raw: string, format: ResumeExportFormat) {
  const stem = raw.normalize("NFC").replace(/\.(pdf|docx|zip|tex)$/iu, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, "_")
    .trim().replace(/^[. ]+|[. ]+$/gu, "").slice(0, 100).trim();
  return `${stem || "resume"}.${resumeExportFormats[format].extension}`;
}

/** Project an already-access-checked draft; only this projection reaches a writer.
 * The editor may pass working edits. A server/MCP caller must resolve an authorized
 * draft and exact revision before invoking this pure operation. */
export function selectResumeExport(draft: ResumeDraft, options: ResumeExportOptions) {
  const selected = options.sectionIds && new Set(options.sectionIds);
  const excluded = { sections: 0, contactBlocks: 0, linkTargets: 0, images: 0 };
  let hasText = false;
  function node(input: ResumeNode): ResumeNode | null {
    if (input.hidden) return null;
    if (input.type === "contact" && !options.includeContact) {
      excluded.contactBlocks += 1;
      return null;
    }
    const { id, type, kind, dates, pageBreakBefore, typography, listStyle, style, dividerAfter, inlineAfter } = input;
    const children = input.children?.map(node).filter((child): child is ResumeNode => child !== null);
    // Resolve legacy Markdown before removing link destinations: otherwise a writer
    // would parse the original Markdown again, reintroducing those targets.
    const runs = options.includeLinks ? input.richText : richTextForNode(input);
    const richText = runs?.map(({ href, ...run }) => {
      if (href && !options.includeLinks) excluded.linkTargets += 1;
      return href && options.includeLinks ? { ...run, href } : run;
    });
    const text = options.includeLinks ? input.text : plainInlineText(richText ?? []);
    const detailTypography=resolveTrailingDetailTypography(input.trailingDetail?.typography);
    const trailingDetail = input.trailingDetail ? { text: input.trailingDetail.text,...(Object.keys(detailTypography).length?{typography:detailTypography}:{}) } as NonNullable<ResumeNode["trailingDetail"]> : undefined;
    if (input.trailingDetail?.href && trailingDetail) {
      if (options.includeLinks) trailingDetail.href = input.trailingDetail.href;
      else excluded.linkTargets += 1;
    }
    if (text.trim() || dates?.trim() || trailingDetail?.text.trim() || richText?.some((run) => run.text.trim())) hasText = true;
    return { id, type, text, kind, dates, pageBreakBefore, typography, listStyle, style, children, richText, trailingDetail, dividerAfter, ...(inlineAfter===undefined?{}:{inlineAfter}) };
  }
  const children: ResumeNode[] = [];
  for (const input of draft.children) {
    if (input.hidden) continue;
    if (input.type === "section" && selected && !selected.has(input.id)) {
      excluded.sections += 1;
      continue;
    }
    const projected = node(input);
    if (projected) children.push(projected);
  }
  // A projected heading cannot disclose an excluded predecessor ID. A stale
  // relation whose nodes remain is checked again by the actual region writer.
  const visibleIds=new Set<string>();
  const collect=(nodes:ResumeNode[])=>nodes.forEach(n=>{visibleIds.add(n.id);collect(n.children??[]);});
  collect(children);
  const prune=(nodes:ResumeNode[])=>nodes.forEach(n=>{if(n.inlineAfter&&!visibleIds.has(n.inlineAfter))delete n.inlineAfter;prune(n.children??[]);});
  prune(children);
  const photo = options.includeImages ? draft.photo : undefined;
  if (draft.photo && !options.includeImages) excluded.images += 1;
  const filename = resumeExportFilename(options.filename ?? (options.includeContact ? draft.name : "resume"), options.format);
  let design={...draft.design, ...(options.paper ? {paper:options.paper}:{})};
  if(design.flowPlan?.some(segment=>segment.mode==="columns"&&segment.firstDisplayBox)){
    const plan=applicableEditableFlowPlan({children,design,photo}),{flowPlan,...ordinary}=design;
    design=plan?{...ordinary,flowPlan:plan}:ordinary;
  }
  return {
    format: options.format, filename, mime: resumeExportFormats[options.format].mime,
    draft: { name: options.includeContact ? draft.name : "Resume", children, design, photo },
    revision: draft.revision, excluded, empty: selected?.size === 0 || (!hasText && !photo),
  };
}
