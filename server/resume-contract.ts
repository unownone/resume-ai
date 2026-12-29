import { z } from "zod";
import { EXPANDED_TREE_LIMITS as treeLimits } from "../packages/domain/import-limits.ts";
import { safeHref,hasLinkedInlineSpaceContext } from "../packages/domain/rich-text.ts";
import { supportsTrailingDetail, trailingDetailMax } from "../packages/domain/trailing-detail.ts";
import { isResumeFont } from "../packages/fonts/catalog.ts";
import type { ResumeDesign, ResumeNode, RichTextRun } from "../packages/domain/types.ts";

export const id = z.string().regex(/^[\w-]{1,100}$/);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const resumeFont = z.string().max(101).refine(isResumeFont, "Select a family from the Google Fonts catalog.");
export const maxNodeDepth = 12;

const typography = z.strictObject({
  font: resumeFont, size: z.number().min(6).max(60),
  weight: z.number().min(100).max(900), color,
  align: z.enum(["left", "center", "right", "justify"]),
  lineHeight: z.number().min(1).max(3),
  letterSpacing: z.number().min(-2).max(6),
  spaceBefore: z.number().min(0).max(80),
  tabWidth: z.number().min(12).max(240),
  italic: z.boolean(), underline: z.boolean(), strike: z.boolean(),
}).partial();
const listStyle = z.strictObject({
  marker: z.enum(["bullet", "circle", "square", "dash", "decimal", "none"]),
  markerInset: z.number().min(0).max(30),
  indent: z.number().min(0).max(8), gap: z.number().min(0).max(40), color,
}).partial();
const text = z.string().max(10000);
export function safeLink(value: string): boolean {
  if (/[\s\\\u0000-\u001f\u007f]/u.test(value)) return false;
  if (!/^(https?:\/\/|mailto:|tel:)/i.test(value)) return false;
  try {
    const link = new URL(value);
    return link.protocol === "http:" || link.protocol === "https:"
      ? !!link.hostname && !link.username && !link.password
      : !!link.pathname;
  } catch {
    return false;
  }
}
const richText = z.array(z.strictObject({
  text,
  color: color.optional(),
  sizePt: z.number().min(6).max(60).optional(),
  spacePt: z.number().min(1).max(120).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  href: z.string().max(2048).refine(safeLink, "Unsupported link URL.").optional(),
}).refine(r=>r.spacePt===undefined||(r.text===" "&&r.color===undefined&&r.sizePt===undefined&&!r.bold&&!r.italic&&!r.underline&&!r.strike),"Explicit inline spacing must be a plain single space.")).max(1000).refine(runs=>runs.every((_,i)=>hasLinkedInlineSpaceContext(runs,i)),"Fixed linked spaces must remain between visible same-target label runs.");
function verifyText(node: { text: string; richText?: RichTextRun[] }, ctx: z.RefinementCtx): void {
  if (node.richText !== undefined &&
      node.richText.map((run) => run.text).join("") !== node.text) {
    ctx.addIssue({ code: "custom", path: ["richText"],
      message: "Rich text runs must reproduce the complete plain text." });
  }
}
export const blockEdit = z.strictObject({ blockId: id, text,
  richText: richText.optional(),
}).superRefine(verifyText);

// Preflight widened sibling arrays before recursive validation. Original-width
// drafts retain their old workspace size limit even if they have many descendants.
export function expandedTreeBudgetIssue(input: unknown): string | undefined {
  if (!Array.isArray(input)) return;
  const stack: {items:unknown[]; depth:number}[] = [{items:input,depth:1}];
  let expanded=false, nodes=0, richRuns=0, textChars=0;
  const issue=()=>expanded&&(nodes>treeLimits.nodes||richRuns>treeLimits.richRuns||textChars>treeLimits.textChars)
    ? "Expanded resume exceeds the aggregate tree budget ("+treeLimits.nodes+" nodes, "+treeLimits.richRuns+" rich runs, "+treeLimits.textChars+" text characters)." : undefined;
  const str=(value:unknown)=>typeof value==="string"?value.length:0;
  const record=(value:unknown)=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
  while(stack.length){
    const {items,depth}=stack.pop()!;
    if(depth>maxNodeDepth&&items.length) return "Resume exceeds the maximum tree depth.";
    const max=depth===1?treeLimits.root:treeLimits.siblings;
    if(items.length>max) return "Resume exceeds the "+max+"-node sibling limit.";
    expanded ||= items.length>(depth===1?treeLimits.legacyRoot:treeLimits.legacySiblings);
    nodes+=items.length;
    const widthBudget=issue();if(widthBudget)return widthBudget;
    for(const raw of items){
      const node=record(raw);if(!node)continue;
      const detail=record(node.trailingDetail);
      textChars+=str(node.text)+str(node.dates)+str(detail?.text)+str(detail?.href);
      if(Array.isArray(node.richText)){
        richRuns+=node.richText.length;
        const runBudget=issue();if(runBudget)return runBudget;
        for(const rawRun of node.richText){
          const run=record(rawRun);if(run)textChars+=str(run.text)+str(run.href);
        }
      }
      const contentBudget=issue();if(contentBudget)return contentBudget;
      if(Array.isArray(node.children)&&node.children.length)stack.push({items:node.children,depth:depth+1});
    }

  }
}

// Build a finite recursive schema so MCP clients can inspect the shape with
// ordinary JSON Schema (without relying on reference resolution).
export function childrenSchema<TStyle extends Partial<ResumeDesign>>(style: { partial(): z.ZodType<TStyle> }): z.ZodType<ResumeNode[]> {
  const base = {
    id, text,
    type: z.enum(["header", "section", "subtitle", "contact", "paragraph",
      "experience", "role", "list", "bullet"]),
    kind: z.enum(["experience", "legacy-experience"]).optional(),
    dates: z.string().max(150).optional(),
    trailingDetail: z.strictObject({
      text: z.string().trim().min(1).max(trailingDetailMax).regex(/^[^\u0000-\u001f\u007f-\u009f]+$/u),
      href: z.string().max(2048).refine((value) => !!safeHref(value), "Unsupported link URL.").optional(),
      typography:z.strictObject({font:resumeFont,size:z.number().min(6).max(60),weight:z.number().min(100).max(900),italic:z.boolean(),color}).partial().optional(),
    }).optional(),
    inlineAfter: id.optional(),
    pageBreakBefore: z.boolean().optional(),
    dividerAfter: z.strictObject({color,widthPt:z.number().min(.25).max(3),gapPt:z.number().min(0).max(24)}).optional(),
    style: style.partial().optional(),
    typography: typography.optional(),
    listStyle: listStyle.optional(),
    richText: richText.optional(),
    factId: id.optional(),
    grounding: z.array(z.strictObject({
      factId: id,
      factRevision: z.number().int().positive().optional(),
      strength: z.enum(["strong", "loose"]),
      confidence: z.number().min(0).max(100).optional(),
      origin: z.enum(["manual", "auto", "mcp", "ai", "import"]).optional(),
      note: z.string().trim().max(200).optional(),
    })).max(12).optional(),
    hidden: z.boolean().optional(),
  };
  const node = (depth: number): z.ZodType<ResumeNode> => z.strictObject({
    ...base,
    children: (depth === maxNodeDepth
      ? z.array(z.never()).max(0)
      : z.array(node(depth + 1)).max(treeLimits.siblings)).optional(),
  }).superRefine((value, ctx) => {
    verifyText(value, ctx);
    if (value.trailingDetail && (!supportsTrailingDetail(value.type) || !value.text.trim() || value.dates?.trim()))
      ctx.addIssue({ code: "custom", path: ["trailingDetail"], message: "A trailing detail requires a nonempty paragraph or subtitle without separate dates." });
    if(value.dividerAfter&&(!["paragraph","section","header","subtitle"].includes(value.type)||!value.text.trim()||value.dates?.trim()||value.trailingDetail))
      ctx.addIssue({code:"custom",path:["dividerAfter"],message:"A divider requires an ordinary nonempty heading or paragraph without separate details."});
    if(value.inlineAfter!==undefined&&(value.type!=="section"||value.inlineAfter===value.id||!value.text.trim()||value.dates||value.trailingDetail||value.pageBreakBefore||value.style||value.typography?.spaceBefore!==0))
      ctx.addIssue({code:"custom",path:["inlineAfter"],message:"An inline heading requires an ordinary section, explicit zero gap and a distinct preceding paragraph."});
    if (value.pageBreakBefore !== undefined && (value.type !== "section" || depth !== 1))
      ctx.addIssue({ code: "custom", path: ["pageBreakBefore"], message: "Page breaks belong to top-level sections." });
  });
  return z.array(node(1)).max(treeLimits.root).superRefine((value,ctx)=>{
    const issue=expandedTreeBudgetIssue(value);if(issue)ctx.addIssue({code:"custom",message:issue});
  });
}

const presentationFields = ["type", "text", "kind", "dates", "trailingDetail", "style",
  "typography", "listStyle", "richText", "pageBreakBefore", "dividerAfter", "inlineAfter"] as const;
type PresentationField = (typeof presentationFields)[number];
export type VisibleResumeNode = Pick<ResumeNode, "id" | "type" | "text" |
  Exclude<PresentationField, "type" | "text">> & { children: VisibleResumeNode[] };

export function projectVisibleNodes(nodes: readonly ResumeNode[] = []): VisibleResumeNode[] {
  return nodes.filter((node) => !node.hidden).map((node) => {
    const { id, type, text, kind, dates, trailingDetail, inlineAfter, pageBreakBefore, dividerAfter, style, typography, listStyle, richText } = node;
    return {
      id, type, text,
      ...(kind === undefined ? {} : { kind }),
      ...(dates === undefined ? {} : { dates }),
      ...(trailingDetail === undefined ? {} : { trailingDetail }),
      ...(inlineAfter === undefined ? {} : { inlineAfter }),
      ...(pageBreakBefore === undefined ? {} : { pageBreakBefore }),
      ...(dividerAfter === undefined ? {} : { dividerAfter }),
      ...(style === undefined ? {} : { style }),
      ...(typography === undefined ? {} : { typography }),
      ...(listStyle === undefined ? {} : { listStyle }),
      ...(richText === undefined ? {} : { richText }),
      children: projectVisibleNodes(node.children),
    };
  });
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .filter(([, field]) => field !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, field]) => [key, canonical(field)]));
  }
  return value;
}

// Content values are intentionally never echoed in verification diagnostics.
type VerifiedField = PresentationField | "hidden" | "factId" | "grounding";
type TreeDifference =
  | { id: string; issue: "missing" | "unexpected" | "parent" | "order" }
  | { id: string; issue: "field"; field: VerifiedField };
interface TreePosition {
  node: ResumeNode;
  position: number;
  parentId: string | null;
}
export function verifyTree(expected: readonly ResumeNode[], actual: readonly ResumeNode[]) {
  const differences: TreeDifference[] = [];
  const presentationWarnings: { id: string; issue: "role_title_has_date_range" }[] = [];
  const flatten = (
    children: readonly ResumeNode[],
    result = new Map<string, TreePosition>(),
    parentId: string | null = null,
  ): Map<string, TreePosition> => {
    children.forEach((node, position) => {
      if (result.has(node.id)) throw Error("Duplicate block ID in verification tree");
      result.set(node.id, { node, position, parentId });
      flatten(node.children ?? [], result, node.id);
    });
    return result;
  };
  const a = flatten(expected), b = flatten(actual);
  for (const [id, entry] of a) {
    const persisted = b.get(id);
    if (!persisted) {
      differences.push({ id, issue: "missing" });
      continue;
    }
    if (entry.parentId !== persisted.parentId) {
      differences.push({ id, issue: "parent" });
    }
    if (entry.position !== persisted.position) {
      differences.push({ id, issue: "order" });
    }
    const orderedFields: readonly VerifiedField[] = [...presentationFields, "hidden", "factId", "grounding"];
    for (const field of orderedFields) {
      if (JSON.stringify(canonical(entry.node[field])) !==
          JSON.stringify(canonical(persisted.node[field]))) {
        differences.push({ id, issue: "field", field });
      }
    }
  }
  for (const [id, { node }] of b) {
    if (!a.has(id)) differences.push({ id, issue: "unexpected" });
    // Non-destructive hint only. Text matching does not prove the reference
    // PDF used a separate date column, and these diagnostics never echo text.
    if (node.type === "role" && !node.dates?.trim() && !node.text.includes("|") &&
        /\s+(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}|present|current|now)\s*[)]?$/iu.test(node.text)) {
      presentationWarnings.push({ id, issue: "role_title_has_date_range" });
    }
  }
  return { matches: differences.length === 0, differenceCount: differences.length,
    differences: differences.slice(0, 100), presentationWarnings: presentationWarnings.slice(0, 100), expectedCount: a.size, actualCount: b.size };
}
