import type { EditableFlowPlan, NativeDisplayBaselines, NativeAdvanceWitnesses, NativeMixedBaselines, NativePitchWitness, NativeAuthoredRegions, NativePdfAdjacentWitness, NativeStyledBlankWitness } from "./flow-layout.ts";
import type { ResumeLockMode } from "./resume-lock.ts";

/** Durable resume document contract. Runtime schema validation still belongs at trust boundaries. */
export type ResumeNodeType = "header" | "section" | "subtitle" | "contact" |
  "paragraph" | "experience" | "role" | "list" | "bullet" | "entry";
export type ExperienceKind = "experience" | "legacy-experience";

export interface RichTextRun {
  text: string;
  href?: string;
  color?: ColorHex;
  /** Explicit local inline size in physical points; omitted inherits paragraph. */
  sizePt?: number;
  /** One literal space with explicit physical advance. */
  spacePt?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}
export type InlineMark = "bold" | "italic" | "underline" | "strike";
// Validated against the shared Google Fonts catalog at workspace boundaries.
export type FontFamily = string;
export type PaperSize = "A4" | "Letter";
/** Hex syntax is validated at the write boundary, not by TypeScript. */
export type ColorHex = string;

export interface ResumeDesign {
  layout?: string;
  /** Explicit reviewed normal-flow layout, separate from built-in templates. */
  flowPlan?: EditableFlowPlan;
  /** Explicit source-reviewed native display baselines; never a browser layout instruction. */
  nativeDisplayBaselines?:NativeDisplayBaselines;
  /** Explicit reviewed exact source lexical advances, native Word only. */
  nativeAdvanceWitnesses?:NativeAdvanceWitnesses;
  /** Reviewed source mixed native baseline pitch only. */
  nativeMixedBaselines?:NativeMixedBaselines;
  /** Owner-reviewed, independently observed PDF line pitch; native Word only. */
  nativePitchWitness?:NativePitchWitness;
  /** Reviewed literal authored regional intervals, native Word only. */
  nativeAuthoredRegions?:NativeAuthoredRegions;
  nativePdfAdjacent?:NativePdfAdjacentWitness;
  nativeStyledBlanks?:NativeStyledBlankWitness;
  font: FontFamily;
  size: number;
  gap: number;
  /** Default symmetric page inset in mm; individually overridden by the four edges. */
  margin: number;
  marginTop?: number;
  marginRight?: number;
  marginBottom?: number;
  marginLeft?: number;
  /** Header/name font size in physical points; unset retains template scaling. */
  nameSize?: number;
  typography?: { date?: DateTypography; emphasisFont?: FontFamily; underlineLinks?: boolean };
  color: ColorHex;
  align: "left" | "center";
  paper: PaperSize;
}
export interface Typography {
  font?: FontFamily;
  size?: number;
  weight?: number;
  color?: ColorHex;
  align?: "left" | "center" | "right" | "justify";
  lineHeight?: number;
  /** Tracking in physical points; inherits like other text properties. */
  letterSpacing?: number;
  /** Local spacing before a block in points; never inherited by descendants. */
  spaceBefore?: number;
  /** Width between explicit tab stops in physical points. */
  tabWidth?: number;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}
/** Role dates inherit the role font unless an independent family is set. */
export type DateTypography = Pick<Typography, "font" | "size" | "italic" | "color">;
export interface ListStyle {
  marker?: "bullet" | "circle" | "square" | "dash" | "decimal" | "none";
  indent?: number;
  /** Marker inset from the list block edge in physical points. */
  markerInset?: number;
  gap?: number;
  color?: ColorHex;
}

/** Optional independent label, optionally linked, for a paragraph or subtitle. */
export type TrailingDetailTypography=Pick<Typography,"font"|"size"|"weight"|"italic"|"color">;
export interface TrailingDetail { text: string; href?: string; typography?: TrailingDetailTypography }
/** Local normal-flow divider after the current paragraph, in physical points. */
export interface ParagraphDivider { color: ColorHex; widthPt: number; gapPt: number }
export interface ResumeNode {
  id: string;
  type: ResumeNodeType;
  text: string;
  children?: ResumeNode[];
  kind?: ExperienceKind;
  dates?: string;
  trailingDetail?: TrailingDetail;
  /** Reviewed authored heading sharing the immediately preceding visible paragraph in the same flow region. */
  inlineAfter?: string;
  /** Explicit boundary before a top-level section in a one-column layout. */
  pageBreakBefore?: boolean;
  dividerAfter?: ParagraphDivider;
  richText?: RichTextRun[];
  typography?: Typography;
  listStyle?: ListStyle;
  style?: Partial<ResumeDesign>;
  hidden?: boolean;
  factId?: string;
  provenance?: unknown;
}
export interface DraftReference { draftId: string; revision: number }
export interface ResumeDraft<TDesign extends Partial<ResumeDesign> = Partial<ResumeDesign>> {
  id: string;
  name: string;
  folderId: string;
  archivedAt?: number;
  archivedFrom?: { id: string; name: string };
  aiTagged?: boolean;
  revision: number;
  children: ResumeNode[];
  design: TDesign;
  photo?: string | null;
  origin?: DraftReference;
  parents?: DraftReference[];
  cherryPick?: { source: DraftReference; blockIds: (string | null)[] };
  lockMode?: ResumeLockMode;
  publishedRevision?: number | null;
  slug?: string | null;
}

export interface KnowledgeFact {
  id: string;
  category: string;
  text: string;
  revision: number;
  source?: unknown;
  /** Reusable semantic block tree, independent of presentation. */
  content?: ResumeNode;
}
export interface KnowledgeEdge { from: string; to: string; type: string }
export interface KnowledgeGraph { facts: KnowledgeFact[]; edges: KnowledgeEdge[] }
export interface ResumeSelection {
  draftId: string;
  baseRevision: number;
  node: ResumeNode;
  facts: KnowledgeFact[];
  edges: KnowledgeEdge[];
}
export interface ResumeTextEdit { blockId: string; text: string; richText?: RichTextRun[] }
export interface ResumePatch {
  draftId: string;
  baseRevision: number;
  nodeId: string;
  edits: ResumeTextEdit[];
}
export type ResumeChange =
  | { blockId: string; field: "text"; original: string; local: string;
      incoming: string; conflict: boolean; originalRichText?: RichTextRun[] | null;
      localRichText?: RichTextRun[] | null; incomingRichText?: RichTextRun[] | null }
  | { blockId: string | null; field: "order"; original: string[]; local: string[];
      incoming: string[]; conflict: boolean };
