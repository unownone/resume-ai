import {SourceTextVectorView} from "./source-text-vector.tsx";
import {sourceTextVector,type SourceTextVector} from "./source-text-vector-model.ts";
import {loadSourceLexicalPreviewRows,sourceLexicalPreviewKey,verifySourceLexicalPreviewRow,type SourceLexicalPreviewRows} from "./pdf-source-lexical-preview.ts";
import {loadMarkedPreviewRows,markedPreviewKey,verifyMarkedPreviewRow,type MarkedPreviewRows} from "./tex-marked-preview.ts";
import {measureNativeAuthoredInk,type NativeAuthoredInkRun} from "./measure-native-authored-ink.ts";
import {measureInlineBodyInk,loadedInlineInkFace,type InlineBodyInk} from "./measure-inline-body-ink.ts";
import {measureMixedSourceInk,type MixedSourceInkRun} from "./measure-mixed-source-ink.ts";
import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import {measureRenderedJoinedWordLines} from "./measure-rendered-joined-word-lines.ts";
import type {MeasuredJoinedWordLines} from "./pdf-joined-blank-review.ts";
import {verifiedInlineHeadingMetric} from "./inline-heading-metrics.ts";
import {joinInlineHeadingRows,supportsInlineHeadingAlignment} from "./inline-heading-flow.ts";
import {measureTexMarker,type TexBlockMarkerMeasure} from "./measure-tex-marker.ts";
import {measureNaturalWords,type NaturalWordsMetric} from "./measure-natural-words.ts";
import {measureTexRegionLeadInk,type TexRegionLeadInk} from "./measure-tex-region-lead.ts";
import {exactPdfFaceCoversText} from "./pdf-font-review.ts";
import {measureSourceTrackingOfBlock} from "./measure-source-tracking.ts";
import type {SourceTrackingMetric} from "./pdf-source-tracking-review.ts";
import { resumeRowMetrics as metrics } from "../packages/domain/row-metrics.ts";
import { nameSizePt, resolvePageMargins } from "../packages/domain/page-design.ts";
import { Button } from "@unownone/destiny";
import { layouts, flows } from "../packages/templates/index.ts";
import {
  plainInlineText,
  richTextForNode,
  safeInlineColor,
  safeInlineSize,
  safeInlineSpace,
  sliceInlineRuns,
} from "../packages/domain/rich-text.ts";
import { seed } from "../server/seed.ts";
import React, { createRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode, Ref } from "react";
import type { ListStyle, ParagraphDivider, ResumeDesign, ResumeDraft, ResumeNode, ResumeNodeType, RichTextRun, Typography } from "../packages/domain/types.ts";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { isBundledFont, isResumeFont } from "../packages/fonts/catalog.ts";
import { previewRemoteFont, resumeCssFont, usedRemoteFamilies } from "./remote-resume-fonts.ts";
import { supportsTrailingDetail, trailingDetailRuns, resolveTrailingDetailTypography } from "../packages/domain/trailing-detail.ts";
import { roleParts, supportsDateRow } from "../packages/domain/role-parts.ts";
import { resolveDateTypography } from "../packages/domain/date-typography.ts";
import { measurePrintPage } from "./print-geometry.ts";
import { Copy, Minus, Plus } from "lucide-react";
import { paginate } from "./paginate.ts";
import { applicableEditableFlowPlan, resolveEditableFlowPlan, applicableFirstDisplayBox, type FirstDisplayBox } from "../packages/domain/flow-layout.ts";
import { fitsReviewedFlow, reviewedColumnGridStyle, matchesReviewedColumnGeometry } from "./reviewed-flow-fit.ts";
import "./preview.css";
import "./resume-fonts.css";

type ContentStyle = CSSProperties & {
  "--text-weight"?: number;
  "--marker-indent"?: string;
  "--marker-inset"?: string;
  "--marker-color"?: string;
};
type LayoutRow = {
  id: string;
  type: ResumeNodeType;
  text: string;
  runs: RichTextRun[];
  marker?: string;
  dividerAfter?: ParagraphDivider;
  dates?: string;
  trailing?: RichTextRun[];
  dateStyle?: CSSProperties;
  trailingStyle?: CSSProperties;
  localColor: boolean;
  localWeight: boolean;
  localAlign: boolean;
  keep: boolean;
  pageBreakBefore?: boolean;
  explicitSpaceBefore?: boolean;
  before: number;
  style: ContentStyle;
  exactSourceSizePt?: number;
  inlineHeading?: LayoutRow;
  fragment?: boolean;
  continuation?: boolean;
  markedSourcePreview?:true;
  lexicalSourcePreview?:true;
  sourceTextVector?:SourceTextVector;
};
type MeasuredRow = LayoutRow & { height: number; index: number };
type Groups = [LayoutRow[], LayoutRow[], LayoutRow[]];
type ListContext = { style: ListStyle; number: number };
type BlockHandler = (id: string) => void;
type PreviewProps = {
  draft: Pick<ResumeDraft, "children" | "photo"> & { design?: Partial<ResumeDesign> };
  selectedId?: string | null;
  onSelect?: BlockHandler;
  onCopyBlock?: BlockHandler;
  readonly?: boolean;
  publicPages?: boolean;
  pageNavigation?: boolean;
  zoomOverride?: number | null;
  onZoomChange?: (zoom: number | null) => void;
};

const mm = 96 / 25.4;
const pt = 96 / 72;
const markerText = {
  bullet: "•",
  circle: "◦",
  square: "▪",
  dash: "–",
  none: "",
};
const settings = {
  font: isResumeFont,
  align: (value: unknown): value is "left" | "center" | "right" | "justify" =>
    typeof value === "string" && ["left", "center", "right", "justify"].includes(value),
  color: (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/iu.test(value),
};
const isMarker = (value: unknown): value is keyof typeof markerText =>
  typeof value === "string" && Object.hasOwn(markerText, value);
function bounded(value: unknown, min: number, max: number, fallback: number): number;
function bounded(value: unknown, min: number, max: number): number | undefined;
function bounded(value: unknown, min: number, max: number, fallback?: number) {
  return typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max
    ? value
    : fallback;
}

function rowsFor(nodes: readonly ResumeNode[], defaults: ResumeDesign, pageBreaks = false, inline = !defaults.layout && !defaults.flowPlan): LayoutRow[] {
  const rows: LayoutRow[] = [], sources:{node:ResumeNode;row:LayoutRow;barrierBefore?:boolean}[]=[];
  let barrier=false;
  function visit(node: ResumeNode, inherited: ResumeDesign, parentTypography: Typography, inheritedList: ListContext | null, root = false) {
    if (node.hidden) {barrier=true;return;}
    const { type, id, children = [] } = node;
    const style = { ...inherited, ...node.style };
    const typography = { ...parentTypography, ...node.typography };
    const [scale, space, weight] = metrics[type] ?? metrics.paragraph;
    const accent = ["section", "subtitle", "experience"].includes(type);
    const runs = richTextForNode(node);
    const text = plainInlineText(runs);
    const list =
      type === "list"
        ? { style: { ...inheritedList?.style, ...node.listStyle }, number: 0 }
        : inheritedList;
    if (text.trim()) {
      if (type === "bullet" && list) list.number++;
      const listStyle =
        type === "bullet" ? { ...list?.style, ...node.listStyle } : null;
      const markerInset = bounded(listStyle?.markerInset, 0, 30);
      const marker = listStyle
        ? listStyle.marker === "decimal"
          ? String(list?.number || 1) + "."
          : isMarker(listStyle.marker)
            ? markerText[listStyle.marker]
            : markerText.bullet
        : undefined;
      const font = settings.font(typography.font)
        ? typography.font
        : style.font;
      const fontWeight = bounded(typography.weight, 100, 900, weight);
      const tracking = bounded(typography.letterSpacing, -2, 6);
      const tabWidth = bounded(typography.tabWidth, 12, 240);
      const color = settings.color(typography.color)
        ? typography.color
        : node.style?.color;
      const align = settings.align(typography.align)
        ? typography.align
        : style.align;
      const size = bounded(typography.size, 6, 60, type === "header"
        ? bounded(style.nameSize, nameSizePt.min, nameSizePt.max, style.size * scale)
        : style.size * scale);
      // Defaults are equivalent to the stylesheet (.89em italic) at the actual resolved role size.
      const dates = supportsDateRow(type) && defaults.typography?.date
        ? resolveDateTypography(defaults.typography.date, size)
        : undefined;
      const detail=resolveTrailingDetailTypography(node.trailingDetail?.typography);
      const divider=node.dividerAfter;
      const dividerAfter=divider&&["paragraph","section","header","subtitle"].includes(type)&&!node.dates&&!node.trailingDetail&&settings.color(divider.color)&&bounded(divider.widthPt,.25,3)!==undefined&&bounded(divider.gapPt,0,24)!==undefined?divider:undefined;
      rows.push({
        id,
        dividerAfter,
        type,
        text,
        runs,
        exactSourceSizePt: node.typography?.size === size && runs.every(r=>r.sizePt===undefined) ? size : undefined,
        marker,
        dates: node.dates,
        trailing: supportsTrailingDetail(type) ? trailingDetailRuns(node.trailingDetail) : [],
        trailingStyle:node.trailingDetail?.typography?{
          ...(detail.font?{fontFamily:resumeCssFont(detail.font),fontSynthesis:"none"}:{}),
          ...(detail.size!==undefined?{fontSize:detail.size*pt}:{}),...(detail.weight!==undefined?{fontWeight:detail.weight}:{}),
          ...(detail.italic!==undefined?{fontStyle:detail.italic?"italic":"normal"}:{}),...(detail.color?{color:detail.color}:{}),
        }:undefined,
        dateStyle: dates && {
          fontSize: dates.size * pt,
          fontStyle: dates.italic ? "italic" : "normal",
          ...(dates.color?{color:dates.color}:{}),
          ...(dates.font ? { fontFamily: resumeCssFont(dates.font), fontSynthesis: "none" } : {}),
        },
        localColor: Boolean(color),
        localWeight: fontWeight !== weight,
        localAlign: settings.align(typography.align),
        pageBreakBefore: pageBreaks && root && type === "section" && node.pageBreakBefore === true,
        explicitSpaceBefore: bounded(node.typography?.spaceBefore, 0, 80) !== undefined,
        keep: !!dividerAfter || ["header", "subtitle", "section", "experience", "role"].includes(
          type,
        ),
        before:
          (bounded(node.typography?.spaceBefore, 0, 80) ?? (listStyle
            ? bounded(listStyle.gap, 0, 40, space * style.gap)
            : space * style.gap)) * pt,
        style: {
          fontFamily: resumeCssFont(font),
          fontSize: size * pt,
          fontWeight,
          "--text-weight": fontWeight,
          fontSynthesis: !isBundledFont(font) ? "none" : typography.italic ? "style" : undefined,
          fontStyle: typography.italic === true ? "italic" : undefined,
          lineHeight: bounded(typography.lineHeight, 1, 3),
          letterSpacing: tracking === undefined ? undefined : tracking * pt,
          tabSize: tabWidth === undefined ? undefined : tabWidth * pt + "px",
          textDecorationLine:
            [
              typography.underline && "underline",
              typography.strike && "line-through",
            ]
              .filter(Boolean)
              .join(" ") || undefined,
          textAlign: align,
          color:
            color ??
            (accent ? style.color : type === "contact" ? "#455b57" : "#172c29"),
          ...(listStyle && {
            "--marker-inset": markerInset === undefined ? undefined : markerInset * pt + "px",
            "--marker-indent":
              bounded(
                listStyle.indent,
                0,
                8,
                marker === "" ? 0 : listStyle.marker === "decimal" ? 1.9 : 1.15,
              ) + "em",
            "--marker-color": settings.color(listStyle.color)
              ? listStyle.color
              : undefined,
          }),
        },
      });
      sources.push({node,row:rows.at(-1)!,barrierBefore:barrier});barrier=false;
    }
    // Moving a legacy sibling under a new employer/role must not turn
    // its local heading typography into a formatting override for all bullets.
    const sharesStyle = type === "section" || type === "header";
    children.forEach((child) =>
      visit(
        child,
        sharesStyle ? style : inherited,
        sharesStyle ? typography : parentTypography,
        list,
      ),
    );
  }
  nodes.forEach((node) => visit(node, defaults, {}, null, true));
  return inline?joinInlineHeadingRows(sources,(previous,heading)=>
    !previous.style.textDecorationLine&&!previous.dates&&!previous.trailing?.length&&
    supportsInlineHeadingAlignment(previous.style.textAlign,heading.style.textAlign)&&
    !/[\t\r\n]/u.test(previous.text+heading.text)&&
    !previous.marker&&!heading.marker&&!previous.dividerAfter
  ).map(row=>row.inlineHeading?{...row,keep:true,exactSourceSizePt:undefined}:row):rows;
}

const inlineTags = [
  ["strike", "s"],
  ["underline", "u"],
  ["italic", "em"],
  ["bold", "strong"],
] as const;
function inlineGroups(runs: readonly RichTextRun[]) {
  const groups: { href?: string; runs: RichTextRun[] }[] = [];
  for (const run of runs) {
    const last = groups.at(-1);
    if (run.href && last && last.href === run.href) last.runs.push(run);
    else groups.push({ href: run.href, runs: [run] });
  }
  return groups;
}

function Inline({ runs }: { runs: readonly RichTextRun[] }) {
  return inlineGroups(runs).map(({ href, runs: group }, i) => {
    const children = group.map(({ text, ...marks }, k) => (
      <React.Fragment key={k}>
        {inlineTags.reduce<ReactNode>(
          (value, [mark, tag]) =>
            marks[mark] ? React.createElement(tag, (mark==="underline"||mark==="strike")&&safeInlineColor(marks.color)?{style:{color:safeInlineColor(marks.color)}}:null, value) : value,
          (text===" "&&safeInlineSpace(marks.spacePt)!==undefined)?<span data-inline-space="true" style={{display:"inline-block",whiteSpace:"pre",width:safeInlineSpace(marks.spacePt)!*pt}}>{text}</span>:(safeInlineColor(marks.color)||safeInlineSize(marks.sizePt))?<span style={{color:safeInlineColor(marks.color),fontSize:safeInlineSize(marks.sizePt)!==undefined?safeInlineSize(marks.sizePt)!*pt:undefined}}>{text}</span>:text,
        )}
      </React.Fragment>
    ));
    return href ? (
      <a
        key={i}
        href={href}
        onClick={(event) => event.stopPropagation()}
        target={/^https?:/i.test(href) ? "_blank" : undefined}
        rel="noopener noreferrer"
      >
        {children}
      </a>
    ) : (
      <React.Fragment key={i}>{children}</React.Fragment>
    );
  });
}

function Block({ row, selected, headingSelected, onSelect, reading = false, noContactRule = false }: { row: LayoutRow; selected: boolean; headingSelected?:boolean; onSelect?: BlockHandler; reading?: boolean; noContactRule?: boolean }) {
  const { id, type, text, runs, style, before } = row;
  const vectorKey=row.sourceTextVector?JSON.stringify(row.sourceTextVector):"";
  const [unsupportedVector,setUnsupportedVector]=useState<string>();
  const vector=row.sourceTextVector&&unsupportedVector!==vectorKey?row.sourceTextVector:undefined;
  const rejectVector=useCallback(()=>setUnsupportedVector(vectorKey),[vectorKey]);
  const trailing = !row.continuation ? row.trailing ?? [] : [];
  const { title, dates } = supportsDateRow(type) && !row.fragment && !trailing.length
    ? roleParts(text, runs, row.dates)
    : { title: runs, dates: [] };
  const heading=row.inlineHeading;
  const linked = [...runs, ...trailing].some((run) => run.href)||!!heading;
  return (
    <div
      className={[
        "sheet-block",
        "sheet-" + type,
        onSelect && "sheet-selectable",
      ]
        .filter(Boolean)
        .join(" ")}
      data-block-id={id}
      data-marked-source-preview={row.markedSourcePreview}
      data-lexical-source-preview={row.lexicalSourcePreview}
      data-proof-size-pt={!row.fragment&&!row.continuation?row.exactSourceSizePt:undefined}
      data-dated-row={dates.length > 0 || undefined}
      data-trailing-row={trailing.length > 0 || undefined}
      data-no-contact-rule={noContactRule ? "true" : undefined}
      data-marker={row.continuation ? "" : row.marker}
      data-local-color={row.localColor || undefined}
      data-local-weight={row.localWeight || undefined}
      data-local-align={row.localAlign || undefined}
      data-mark={
        type === "role"
          ? Array.from((text.split("|")[0].split(",").at(-1) ?? "").trim())[0]
          : undefined
      }
      style={{
        ...style,
        ...(heading&&style.textAlign==="justify"?{textAlignLast:"left"}:{}),
        marginTop: before,
        ...(vector?{position:"relative",height:vector.height}:{}),
        ...(reading && { "--public-row-size": style.fontSize + "px" }),
      }}
      data-inline-heading-row={!!heading||undefined}
      {...(reading && (type === "header" || type === "section") && {
        role: "heading",
        "aria-level": type === "header" ? 1 : 2,
      })}
      {...(onSelect && {
        role: linked ? "group" : "button",
        tabIndex: 0,
        ...(linked
          ? { "aria-label": "Resume block: " + text.slice(0, 60) }
          : { "aria-pressed": selected }),
        "data-selected": selected || undefined,
        onClick: () => onSelect(id),
        onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
          if (
            event.target === event.currentTarget &&
            (event.key === "Enter" || event.key === " ")
          ) {
            event.preventDefault();
            onSelect(id);
          }
        },
      })}
    >
      {vector?<SourceTextVectorView model={vector} style={style} onUnsupported={rejectVector}/>:<span className={dates.length ? "sheet-dated-title" : undefined}><Inline runs={title} /></span>}
      {heading&&<>{title.length>0&&<span data-inline-heading-separator="true"> </span>}<span
        className="sheet-inline-heading sheet-section"
        data-block-id={heading.id} data-inline-heading-id={heading.id}
        style={{...heading.style,fontStyle:heading.style.fontStyle??"normal",lineHeight:heading.style.lineHeight??1.18,letterSpacing:heading.style.letterSpacing??"-.02em"}}
        role="heading" aria-level={2} data-selected={headingSelected||undefined}
        {...(onSelect&&{tabIndex:0,onClick:(event:React.MouseEvent)=>{event.stopPropagation();onSelect(heading.id);},onKeyDown:(event:React.KeyboardEvent)=>{if(event.target===event.currentTarget&&(event.key==="Enter"||event.key===" ")){event.preventDefault();event.stopPropagation();onSelect(heading.id);}}})}
      ><Inline runs={heading.runs}/></span></>}

      {dates.length > 0 && <span className="sheet-dates" style={row.dateStyle}><Inline runs={dates} /></span>}
      {trailing.length > 0 && <span className="sheet-trailing-detail" style={row.trailingStyle}><Inline runs={trailing} /></span>}
      {(heading?.dividerAfter??row.dividerAfter)&&(()=>{const divider=(heading?.dividerAfter??row.dividerAfter)!;return <span aria-hidden="true" className="sheet-local-divider" style={{display:"block",width:"100%",height:divider.widthPt*pt,marginTop:divider.gapPt*pt,backgroundColor:divider.color}}/>;})()}
    </div>
  );
}

export function appendMeasuredInline(element: HTMLElement, runs: readonly RichTextRun[]) {
  const doc = element.ownerDocument;
  for (const { href, runs: group } of inlineGroups(runs)) {
    const anchor = href ? doc.createElement("a") : null;
    if (anchor && href) {
      anchor.href = href;
      element.append(anchor);
    }
    const parent = anchor ?? element;
    for (const { text, ...marks } of group) {
      const color=safeInlineColor(marks.color),size=safeInlineSize(marks.sizePt),space=text===" "?safeInlineSpace(marks.spacePt):undefined;
      const leaf=doc.createTextNode(text);
      const ink=color||size!==undefined||space!==undefined?doc.createElement("span"):null;
      if(ink){if(space!==undefined){ink.dataset.inlineSpace="true";ink.style.display="inline-block";ink.style.whiteSpace="pre";ink.style.width=space*pt+"px";}if(color)ink.style.color=color;if(size!==undefined)ink.style.fontSize=`${size*pt}px`;ink.append(leaf);}
      parent.append(
        inlineTags.reduce<Node>((node, [mark, tag]) => {
          if (!marks[mark]) return node;
          const wrapper = doc.createElement(tag);
          if((mark==="underline"||mark==="strike")&&color)wrapper.style.color=color;
          wrapper.append(node);
          return wrapper;
        }, ink??leaf),
      );
    }
  }
}

// Measure the same styled runs that the visible fragment and print receive.
// Cutting rendered text rather than source Markdown preserves links and marks.
function splitBlock(element: HTMLElement, row: MeasuredRow, capacity: number): MeasuredRow[] {
  const copy = element.cloneNode(false) as HTMLElement;
  element.after(copy);
  try {
    const chars = Array.from(row.text);
    const offsets = [0];
    for (const char of chars) offsets.push((offsets.at(-1) ?? 0) + char.length);
    let low = 0;
    let high = chars.length;
    const measure = (start: number, end: number, continuation = row.continuation) => {
      copy.replaceChildren();
      const trailing = !continuation && row.trailing?.length ? element.querySelector(".sheet-trailing-detail") : null;
      if (trailing) copy.dataset.trailingRow = "true";
      else delete copy.dataset.trailingRow;
      if (continuation) copy.dataset.marker = "";
      else if (row.marker !== undefined) copy.dataset.marker = row.marker;
      const content = copy.ownerDocument.createElement("span");
      copy.append(content);
      appendMeasuredInline(content, sliceInlineRuns(row.runs, start, end));
      if (trailing) copy.append(trailing.cloneNode(true));
      if(end===row.text.length&&row.inlineHeading){
        const separator=element.querySelector("[data-inline-heading-separator]"),heading=element.querySelector("[data-inline-heading-id]");
        if(separator&&end>start)copy.append(separator.cloneNode(true));if(heading)copy.append(heading.cloneNode(true));
      }
      const divider=end===row.text.length?element.querySelector(".sheet-local-divider"):null;
      if(divider)copy.append(divider.cloneNode(true));
      return copy.getBoundingClientRect().height;
    };
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (measure(0, offsets[mid]) <= capacity) low = mid;
      else high = mid;
    }
    let cut = offsets[low];
    const space = row.text.slice(0, cut).search(/\s\S*$/u);
    if (space > cut * 0.8) cut = space + 1;
    return [
      [0, cut],
      [cut, row.text.length],
    ].map(([start, end], i) => ({
      ...row,
      text: row.text.slice(start, end),
      runs: sliceInlineRuns(row.runs, start, end),
      fragment: true,
      continuation: row.continuation || i > 0,
      dividerAfter:end===row.text.length?row.dividerAfter:undefined,
      inlineHeading:end===row.text.length?row.inlineHeading:undefined,
      height: measure(start, end, row.continuation || i > 0),
    }));
  } finally {
    copy.remove();
  }
}

type SheetStyle = CSSProperties & {
  width: number;
  height: number;
  padding: string;
  "--inset-top": string;
  "--inset-right": string;
  "--inset-bottom": string;
  "--inset-left": string;
  "--tone": string;
  "--emphasis-font"?: string;
  "--tracks": string;
  "--reviewed-gutter"?: string;
  "--reviewed-right-end-inset"?: string;
  "--reviewed-left-panel-color"?: string;
  "--reviewed-left-panel-padding"?: string;
  "--reviewed-left-panel-start"?: string;
};
export function compose(children: ResumeNode[], design: ResumeDesign, photo?: string | null) {
  const layout = design.layout ? layouts[design.layout] : undefined;
  const [head, main, aside] = layout ? flows(children, layout) : [[], children, []];
  const groups: Groups = [rowsFor(head, design), rowsFor(main, design, !layout?.side), rowsFor(aside, design)];
  const side = groups[2].length ? layout?.side : undefined;
  const ratio = layout?.ratio ?? 0.34;
  const small = ratio + "fr",
    large = 1 - ratio + "fr";
  const letter = design.paper === "Letter";
  const width = letter ? 816 : 210 * mm,
    height = letter ? 1056 : 297 * mm;
  const [top, right, bottom, left] = resolvePageMargins(design).map((margin) => margin * mm);
  const padding = [top, right, bottom, left].map((inset) => inset + "px");
  const style: SheetStyle = {
    width,
    height,
    padding: padding.join(" "),
    "--tone": design.color,
    "--emphasis-font": design.typography?.emphasisFont ? resumeCssFont(design.typography.emphasisFont) : undefined,
    "--inset-top": padding[0],
    "--inset-right": padding[1],
    "--inset-bottom": padding[2],
    "--inset-left": padding[3],
    "--tracks":
      side === "left"
        ? small + " " + large
        : side
          ? large + " " + small
          : "1fr",
  };
  return {
    groups,
    reviewedColumns: undefined as "left-first" | "right-first" | undefined,
    reviewedLeftPanel: false,
    verticalInsets: top + bottom,
    pageBreaksSuppressed: !!layout?.side && children.some((node) => node.type === "section" && node.pageBreakBefore && !node.hidden),
    portrait: layout?.photo && groups[0].some((row) => row.type === "header"),
    photo,
    style,
    attributes: {
      "data-layout": layout?.family,
      "data-link-underline": design.typography?.underlineLinks === false ? "off" : undefined,
      "data-emphasis-font": design.typography?.emphasisFont ? "on" : undefined,
      "data-logos": layout?.logos,
      "data-heading": layout?.heading,
      "data-side": side,
      "data-banner": layout?.banner,
      "data-panel": side && layout?.panel,
      "data-motif": layout?.motif,
    },
  };
}

function Sheet({
  model,
  groups,
  measure,
  scale,
  onSelect,
  onCopyBlock,
  selectedId,
  thumbnail,
  reading = false,
  headings = reading,
}: {
  model: ReturnType<typeof compose>;
  groups: Groups;
  measure?: Ref<HTMLDivElement>;
  scale?: number;
  onSelect?: BlockHandler;
  onCopyBlock?: BlockHandler;
  selectedId?: string | null;
  thumbnail?: boolean;
  reading?: boolean;
  headings?: boolean;
}) {
  const hasExplicitDividers = model.groups.some((group) =>
    group.some((r) => Boolean(r.dividerAfter || r.inlineHeading?.dividerAfter)),
  );
  const region = (index: 0 | 1 | 2) =>
    groups[index].map((row, i) => {
      const block = (
        <Block
          key={row.id}
          row={thumbnail && !i ? { ...row, before: 0 } : row}
          noContactRule={row.type === "contact" && !row.dividerAfter && hasExplicitDividers}
          selected={selectedId === row.id}
          headingSelected={selectedId === row.inlineHeading?.id}
          reading={headings}
          onSelect={onSelect}
        />
      );
      if (!onCopyBlock) return block;
      const copyRow=selectedId===row.inlineHeading?.id?row.inlineHeading??row:row;
      return (
        <div className="sheet-action" key={row.id}>
          {block}
          <Button
            variant="ghost"
            type="button"
            className="sheet-copy"
            aria-label={"Copy block: " + copyRow.text.slice(0, 60)}
            title="Copy block"
            onClick={() => onCopyBlock(copyRow.id)}
          >
            <Copy size={16} />
          </Button>
        </div>
      );
    });
  return (
    <div
      {...model.attributes}
      data-reviewed-columns={model.reviewedColumns}
      data-reviewed-left-panel={model.reviewedLeftPanel || undefined}
      ref={measure}
      aria-hidden={measure || thumbnail ? true : undefined}
      className={"resume-sheet" + (measure ? " sheet-probe" : "")}
      style={{
        ...model.style,
        height: measure || reading ? "auto" : model.style.height,
        ...(reading && {
          width: "100%", maxWidth: model.style.width, padding: "var(--public-resume-inset)",
          "--inset-top": "var(--public-resume-inset)", "--inset-right": "var(--public-resume-inset)",
          "--inset-bottom": "var(--public-resume-inset)", "--inset-left": "var(--public-resume-inset)",
        }),
        transform: scale ? "scale(" + scale + ")" : undefined,
      }}
    >
      <div
        className="sheet-top"
        data-portrait={model.portrait && !!groups[0].length}
      >
        {region(0)}
        {model.portrait && !!groups[0].length && (
          <div className="sheet-portrait" aria-hidden="true">
            {model.photo ? (
              <img src={model.photo} alt="" />
            ) : (
              model.groups[0]
                .find((row) => row.type === "header")
                ?.text.trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((word) => Array.from(word)[0])
                .join("")
            )}
          </div>
        )}
      </div>
      <div className="sheet-columns">
        {model.reviewedColumns === "right-first" && <div className="sheet-side">{region(2)}</div>}
        <div className="sheet-main">{region(1)}</div>
        {model.reviewedColumns !== "right-first" && <div className="sheet-side">{region(2)}</div>}
      </div>
    </div>
  );
}

const example = seed(true).drafts[0]?.children ?? [];
export function TemplatePreview({ design }: { design: ResumeDesign }) {
  const model = compose(example, design);
  return <Sheet model={model} groups={model.groups} thumbnail />;
}

// Shared typography and block renderer, without fixed paper dimensions or chrome.
export function PublicResumeDocument({ draft }: { draft: PreviewProps["draft"] }) {
  const design = { ...defaultDesign, ...draft.design };
  const model = compose(draft.children, design, draft.photo);
  return <Sheet model={model} groups={model.groups} reading />;
}

const defaultDesign: ResumeDesign = {
  font: "Instrument Sans",
  gap: 14,
  size: 11,
  color: "#006b58",
  align: "left",
  margin: 16,
  paper: "A4",
};

// Both the editor and PDF plan use the same measured, unscaled DOM pagination.
function measurePages(model: ReturnType<typeof compose>, container: HTMLElement): Groups[] {
  const { height } = model.style;
  const [top, columns] = container.children;
  const full = height - model.verticalInsets - 2;
  function flow(region: Element, index: 0 | 1 | 2, capacity = full) {
    const elements = Array.from(region.children);
    const temporary:HTMLElement[]=[];
    const addProbe=(element:HTMLElement)=>{region.append(element);temporary.push(element);elements.push(element);return elements.length-1;};
    try{
      const measured:MeasuredRow[]=model.groups[index].flatMap((row,i)=>{
        const element=elements[i],height=element.getBoundingClientRect().height;
        // A combined row that cannot fit on its own page must not lose the
        // semantic heading while fragmenting. Use independently measured
        // normal rows instead of inventing a clipped/overlaid terminal line.
        if(row.inlineHeading&&height>full&&element instanceof HTMLElement){
          const heading=element.querySelector<HTMLElement>("[data-inline-heading-id]");
          const divider=element.querySelector(".sheet-local-divider");
          if(heading){
            const body=element.cloneNode(true) as HTMLElement;
            body.querySelector("[data-inline-heading-id]")?.remove();
            body.querySelector("[data-inline-heading-separator]")?.remove();
            body.querySelector(".sheet-local-divider")?.remove();
            delete body.dataset.inlineHeadingRow;
            const headingBlock=document.createElement("div");
            headingBlock.className="sheet-block sheet-section";
            headingBlock.dataset.blockId=row.inlineHeading.id;
            headingBlock.style.cssText=heading.style.cssText;
            headingBlock.style.marginTop=row.inlineHeading.before+"px";
            headingBlock.append(...Array.from(heading.childNodes,n=>n.cloneNode(true)));
            if(divider)headingBlock.append(divider.cloneNode(true));
            const bodyIndex=addProbe(body),headingIndex=addProbe(headingBlock);
            return [
              {...row,inlineHeading:undefined,keep:false,index:bodyIndex,height:body.getBoundingClientRect().height},
              {...row.inlineHeading,index:headingIndex,height:headingBlock.getBoundingClientRect().height},
            ];
          }
        }
        return [{...row,index:i,height}];
      });
      return paginate(
        measured,
        full,
        (row, room) => {
          const element = elements[row.index];
          return element instanceof HTMLElement ? splitBlock(element, row, room) : [];
        },
        capacity,
      );
    }finally{for(const element of temporary)element.remove();}
  }
  const tops = flow(top, 0);
  const lastTop = tops.at(-1) ?? [];
  const first =
    full -
    Math.max(
      model.portrait ? 88 : 0,
      lastTop.reduce((sum, row) => sum + row.before + row.height, 0),
    ) -
    (lastTop.length ? 30 : 0);
  // Main is measured separately from the identity header. Honor an
  // explicit break here if page one already contains that header, but
  // never manufacture an empty leading page when the document starts
  // with a section.
  const breakAfterHeader = lastTop.length && model.groups[1][0]?.pageBreakBefore;
  const room = breakAfterHeader || first < full * 0.25 ? 0 : first;
  const main = flow(columns.children[0], 1, room);
  const side = flow(columns.children[1], 2, room);
  const result = tops.slice(0, -1).map<Groups>((rows) => [rows, [], []]);
  for (let i = 0; i < Math.max(main.length, side.length); i++)
    result.push([i ? [] : lastTop, main[i] ?? [], side[i] ?? []]);
  return result;
}

export type RegionParagraphMetric=ParagraphMetric & {segment:number;region:"lead"|"left"|"right"|"main";lines:number;lineHeight:number;size:number;left:number;panelTop?:number;panelBottom?:number;texRegionLeadInk?:TexRegionLeadInk;nativeAuthoredInk?:NativeAuthoredInkRun[];dateBaselinePt?:number;mixedSourceInk?:MixedSourceInkRun[];markedSourcePreview?:true};
export type ParagraphMetric={id:string;inlineHeadingOf?:string;top:number;height:number;marginBefore:number;baseline:number;lastBaseline?:number;lineCount?:number;sizePt?:number;lineHeightPt?:number;singleLine?:boolean;inkAscentPt?:number;inkDescentPt?:number;inkFace?:{font:string;weight:number;italic:boolean};tracking?:SourceTrackingMetric;naturalWords?:NaturalWordsMetric;actualWordLines?:MeasuredJoinedWordLines;markerGlyph?:TexBlockMarkerMeasure;inlineBodyInk?:InlineBodyInk};
/** Measure the ordinary unscaled flow before pagination, using the same Sheet
 * as the editor. Baseline markers are temporary, zero-sized and must not alter
 * any block geometry. Only verified observations are returned. */
export async function captureParagraphMetrics(draft:PreviewProps["draft"],options:{provisional?:boolean}={}):Promise<ParagraphMetric[]>{
 const model=compose(draft.children,{...defaultDesign,...draft.design},draft.photo);
 if(draft.design?.layout||draft.design?.flowPlan||draft.photo||model.groups[2].length)throw Error("Source spacing needs an ordinary one-column candidate.");
 const host=document.createElement("div");host.inert=true;host.setAttribute("aria-hidden","true");
 Object.assign(host.style,{position:"fixed",top:"0",left:"0",visibility:"hidden",pointerEvents:"none",zIndex:"-1"});document.body.append(host);
 const root=createRoot(host),probe=createRef<HTMLDivElement>();
 try{
  flushSync(()=>root.render(<Sheet model={model} groups={model.groups} measure={probe}/>));
  if(!probe.current)throw Error("Could not measure editable candidate.");
  probe.current.getBoundingClientRect();await document.fonts.ready;
  const pages=measurePages(model,probe.current);
  if(pages.length!==1&&!options.provisional)throw Error("Measured source spacing requires one complete candidate page.");
  // The paginator removes ordinary first-row gap. Measure the actual page,
  // never the unpaginated probe whose first gap differs from both outputs.
  const naturalGroups:Groups=model.groups.map(rows=>rows.map((r,i)=>i===0?{...r,before:0}:r)) as Groups;
  flushSync(()=>root.render(<Sheet model={model} groups={options.provisional?naturalGroups:pages[0]}/>));
  const sheet=host.querySelector<HTMLElement>(".resume-sheet");if(!sheet)throw Error("Could not measure editable candidate page.");
  return measureParagraphMetrics(sheet);
 }finally{root.unmount();host.remove();}
}

function measureParagraphMetrics(sheet:HTMLElement,segment?:number,onlyIds?:ReadonlySet<string>,nativePitchInk=false,nativeAdjacentInk=false):ParagraphMetric[] {
  const sheetRect=sheet.getBoundingClientRect(),pixels=72/96;
  const metric:ParagraphMetric[]=[];
  for(const block of sheet.querySelectorAll<HTMLElement>(".sheet-block")){
   const id=block.dataset.blockId;if(!id||onlyIds&&!onlyIds.has(id))continue;
   const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);let first:Text|undefined;
   while(walker.nextNode()){const n=walker.currentNode as Text;if(n.textContent?.trim()&&n.parentElement&&!n.parentElement.closest(".sheet-dates,.sheet-inline-heading,.sheet-marker")){first=n;break;}}
   if(!first?.parentNode)continue;
   const before=block.getBoundingClientRect(),style=getComputedStyle(block),margin=parseFloat(style.marginTop);
   const marker=document.createElement("span");Object.assign(marker.style,{display:"inline-block",width:"0px",height:"0px",verticalAlign:"baseline",margin:"0px",padding:"0px",border:"0px"});
   first.parentNode.insertBefore(marker,first);
   let baseline=NaN,during:DOMRect|undefined;
   try{baseline=marker.getBoundingClientRect().bottom;during=block.getBoundingClientRect();}finally{marker.remove();}
   const after=block.getBoundingClientRect();
   if(!during||![baseline,margin,before.top,before.height].every(Number.isFinite)||Math.abs(before.height-during.height)>.02||Math.abs(before.top-during.top)>.02||Math.abs(before.height-after.height)>.02||Math.abs(before.top-after.top)>.02)continue;
   // Independently measure the last body baseline on the same ephemeral
   // probe. Exclude separately positioned dates/details, and reject a marker
   // that would change wrapping or linebox height.
   const tailWalker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),lineCenters:number[]=[];let last:Text|undefined;
   while(tailWalker.nextNode()){const n=tailWalker.currentNode as Text;
     if(!n.textContent?.trim()||n.parentElement?.closest(".sheet-dates,.sheet-trailing-detail,.sheet-marker,.sheet-inline-heading"))continue;
     last=n;const r=document.createRange();r.selectNodeContents(n);for(const rect of r.getClientRects()){
       if(rect.width<=0||rect.height<=0)continue;const center=(rect.top+rect.bottom)/2;if(!lineCenters.some(c=>Math.abs(c-center)<2))lineCenters.push(center);
     }
   }
   let lastBaseline:number|undefined;
   if(last?.parentNode&&lineCenters.length){
     last.parentNode.insertBefore(marker,last.nextSibling);
     let measured=NaN,withMarker:DOMRect|undefined;
     try{measured=marker.getBoundingClientRect().bottom;withMarker=block.getBoundingClientRect();}finally{marker.remove();}
     const restored=block.getBoundingClientRect();
     if(withMarker&&Number.isFinite(measured)&&measured>=baseline-.02&&Math.abs(withMarker.height-before.height)<.02&&Math.abs(withMarker.top-before.top)<.02&&Math.abs(restored.height-before.height)<.02&&Math.abs(restored.top-before.top)<.02)lastBaseline=(measured-sheetRect.top)*pixels;
   }
   let ink:Pick<ParagraphMetric,"sizePt"|"lineHeightPt"|"singleLine"|"inkAscentPt"|"inkDescentPt"|"inkFace">={};
   const parent=first.parentElement,range=document.createRange();range.selectNodeContents(first);
   if(parent&&(block.dataset.inlineHeadingRow?block.firstElementChild?.textContent:block.textContent)?.trim()===first.textContent?.trim()&&range.getClientRects().length===1){
    const fontStyle=getComputedStyle(parent),ctx=document.createElement("canvas").getContext("2d");
    const fs=parseFloat(fontStyle.fontSize),lh=parseFloat(fontStyle.lineHeight);
    if(ctx&&Number.isFinite(fs)&&Number.isFinite(lh)){
     ctx.font=`${fontStyle.fontStyle} ${fontStyle.fontWeight} ${fontStyle.fontSize} ${fontStyle.fontFamily}`;
     const bounds=ctx.measureText(first.textContent||"");
     if(Number.isFinite(bounds.actualBoundingBoxAscent)&&Number.isFinite(bounds.actualBoundingBoxDescent)){
      const family=fontStyle.fontFamily.split(",")[0].trim().replace(/^["']|["']$/gu,""),weight=parseFloat(fontStyle.fontWeight),font=family.endsWith(" Resume")?family.slice(0,-7):"";
      const face={font,weight,italic:fontStyle.fontStyle==="italic"};
      const text=first.textContent??"";
      const loaded=(["Inter","Instrument Sans","Source Serif 4","Noto Sans","Space Grotesk","Raleway"].includes(font)||Object.hasOwn(historicalPortableFamilies,font))&&
        ["normal","italic"].includes(fontStyle.fontStyle)&&exactPdfFaceCoversText(face,text)&&[...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight===String(weight)&&(f.style||"normal")===fontStyle.fontStyle)&&
        document.fonts.check(`${fontStyle.fontStyle} ${weight} ${fs}px "${family}"`,text);
      ink={sizePt:fs*pixels,lineHeightPt:lh*pixels,singleLine:true,inkAscentPt:bounds.actualBoundingBoxAscent*pixels,inkDescentPt:bounds.actualBoundingBoxDescent*pixels,...(loaded?{inkFace:face}:{})};
     }
    }
   }
   let regional:Partial<RegionParagraphMetric>={};
   if(segment!==undefined){
    const parent=first.parentElement,style=parent&&getComputedStyle(parent);
    const fs=style&&parseFloat(style.fontSize),lh=style&&parseFloat(style.lineHeight);
    const textWalker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),centers:number[]=[];
    while(textWalker.nextNode()){const n=textWalker.currentNode as Text;if(!n.textContent?.trim()||n.parentElement?.closest(".sheet-dates,.sheet-marker,.sheet-trailing-detail,.sheet-inline-heading"))continue;
     const r=document.createRange();r.selectNodeContents(n);for(const rect of r.getClientRects()){if(rect.width<=0||rect.height<=0)continue;const center=(rect.top+rect.bottom)/2;if(!centers.some(c=>Math.abs(c-center)<2))centers.push(center);}
    }
    const region=block.closest(".sheet-top")?"lead":block.closest(".sheet-side")?"right":sheet.dataset.reviewedColumns?"left":"main";
    if(typeof fs!=="number"||typeof lh!=="number"||!Number.isFinite(fs)||!Number.isFinite(lh)||!centers.length)continue;
    const panel=region==="left"&&sheet.dataset.reviewedLeftPanel?block.closest<HTMLElement>(".sheet-main"):undefined;
    const panelRect=panel?.getBoundingClientRect();
    // Exact one-line date baseline, only on explicit native ink review.
    // The temporary marker may not change either row or date geometry.
    let dateBaselinePt:number|undefined;
    if(nativePitchInk&&block.dataset.datedRow&&centers.length===1){
      const date=block.querySelector<HTMLElement>(":scope > .sheet-dates");
      if(date){
       const walker=document.createTreeWalker(date,NodeFilter.SHOW_TEXT),leaves:Text[]=[];
       while(walker.nextNode()){const n=walker.currentNode as Text;if(n.data.trim())leaves.push(n);}
       const leaf=leaves.length===1?leaves[0]:undefined;
       if(leaf?.parentNode){
        const r=document.createRange();r.selectNodeContents(leaf);const rects=r.getClientRects(),dateBefore=date.getBoundingClientRect();
        if(rects.length===1&&rects[0].width>0){
         leaf.parentNode.insertBefore(marker,leaf);
         let measured=NaN,duringRow:DOMRect|undefined,duringDate:DOMRect|undefined;
         try{measured=marker.getBoundingClientRect().bottom;duringRow=block.getBoundingClientRect();duringDate=date.getBoundingClientRect();}finally{marker.remove();}
         const stable=(a:DOMRect,b:DOMRect|undefined)=>!!b&&["x","y","width","height"].every(k=>Math.abs(a[k as keyof DOMRect] as number-(b[k as keyof DOMRect] as number))<.02);
         if(Number.isFinite(measured)&&stable(before,duringRow)&&stable(dateBefore,duringDate)&&stable(before,block.getBoundingClientRect())&&stable(dateBefore,date.getBoundingClientRect()))dateBaselinePt=(measured-sheetRect.top)*pixels;
        }
       }
      }
    }
    regional={segment,region,dateBaselinePt,...(block.dataset.markedSourcePreview==="true"?{markedSourcePreview:true as const}:{}),...(region==="main"||nativePitchInk?{nativeAuthoredInk:measureNativeAuthoredInk(block,nativeAdjacentInk)}:{}),mixedSourceInk:measureMixedSourceInk(block,sheetRect.top),...((region==='lead'||region==='main')&&centers.length===1?{texRegionLeadInk:measureTexRegionLeadInk(block,region==='main')}:{}),lines:centers.length,lineHeight:lh*pixels,size:fs*pixels,left:(before.left-sheetRect.left)*pixels,...(panelRect?{panelTop:(panelRect.top-sheetRect.top)*pixels,panelBottom:(panelRect.bottom-sheetRect.top)*pixels}:{})};
   }
   const body:ParagraphMetric={...(block.dataset.inlineHeadingRow&&block.firstElementChild instanceof HTMLElement&&lastBaseline!==undefined?{inlineBodyInk:measureInlineBodyInk(block.firstElementChild,(baseline-sheetRect.top)*pixels,lastBaseline)}:{}),id,top:(before.top-sheetRect.top)*pixels,height:before.height*pixels,marginBefore:margin*pixels,baseline:(baseline-sheetRect.top)*pixels,lastBaseline,lineCount:lineCenters.length||undefined,...ink,...regional,tracking:block.dataset.inlineHeadingRow?undefined:measureSourceTrackingOfBlock(block),naturalWords:block.dataset.inlineHeadingRow?undefined:measureNaturalWords(block),actualWordLines:block.dataset.inlineHeadingRow?undefined:measureRenderedJoinedWordLines(block),markerGlyph:measureTexMarker(block)};
   metric.push(body);
   if(block.dataset.inlineHeadingRow&&last&&last.parentNode&&lastBaseline!==undefined){
    const heading=block.querySelector<HTMLElement>("[data-inline-heading-id]");
    const headingId=heading?.dataset.inlineHeadingId;
    if(!heading||!headingId)continue;
    const headingWalker=document.createTreeWalker(heading,NodeFilter.SHOW_TEXT),leaves:Text[]=[];
    while(headingWalker.nextNode()){
      const leaf=headingWalker.currentNode as Text;if(leaf.textContent?.trim())leaves.push(leaf);
    }
    // Only actual uniform one-glyph-run headings are a source geometry
    // witness. Mixed or wrapped heading stays editable but no geometry is
    // inferred from its requested style or detached approximations.
    if(leaves.length!==1||!leaves[0].parentElement)continue;
    const leaf=leaves[0],headRange=document.createRange(),tailRange=document.createRange();
    headRange.selectNodeContents(leaf);tailRange.selectNodeContents(last);
    const headRects=[...headRange.getClientRects()],tailRects=[...tailRange.getClientRects()];
    if(headRects.length!==1||!tailRects.length)continue;
    const hr=headRects[0],tr=tailRects.at(-1)!;
    const hs=getComputedStyle(leaf.parentElement!),fontSize=parseFloat(hs.fontSize),lineHeight=parseFloat(hs.lineHeight);
    const ctx=document.createElement("canvas").getContext("2d");if(!ctx)continue;
    ctx.font=`${hs.fontStyle} ${hs.fontWeight} ${hs.fontSize} ${hs.fontFamily}`;
    const bounds=ctx.measureText(leaf.textContent??"");
    leaf.parentNode!.insertBefore(marker,leaf.nextSibling);
    let headBaseline=NaN,unchanged=false;
    try{
      headBaseline=marker.getBoundingClientRect().bottom;
      const blockAfter=block.getBoundingClientRect(),headAfter=headRange.getBoundingClientRect(),tailAfter=tailRange.getClientRects()[tailRects.length-1];
      const rectSame=(a:DOMRect,b:DOMRect)=>[a.top-b.top,a.left-b.left,a.width-b.width,a.height-b.height].every(d=>Math.abs(d)<.02);
      unchanged=!!tailAfter&&rectSame(before,blockAfter)&&rectSame(hr,headAfter)&&rectSame(tr,tailAfter);
    }finally{marker.remove();}
    if(!unchanged)continue;
    const measured=verifiedInlineHeadingMetric(body,{id:headingId,top:(hr.top-sheetRect.top)*pixels,bottom:(before.bottom-sheetRect.top)*pixels,baseline:(headBaseline-sheetRect.top)*pixels,left:(hr.left-sheetRect.left)*pixels,bodyRight:(tr.right-sheetRect.left)*pixels,inkAscentPt:bounds.actualBoundingBoxAscent*pixels,inkDescentPt:bounds.actualBoundingBoxDescent*pixels,sizePt:fontSize*pixels,lineHeightPt:lineHeight*pixels,inkFace:loadedInlineInkFace(hs,leaf.textContent??"")});
    if(measured)metric.push({...regional,...measured,...(segment!==undefined?{lines:1,lineHeight:lineHeight*pixels,size:fontSize*pixels,left:(hr.left-sheetRect.left)*pixels}:{})});
   }
  }return metric;
}

type SheetModel = ReturnType<typeof compose> & {columnGeometry?:{leftFraction:number;gutterPt:number;rightEndInsetPt?:number};firstDisplayBox?:FirstDisplayBox;ordinaryDisplayModel?:ReturnType<typeof compose>;markedPreviewRows?:MarkedPreviewRows;lexicalPreviewRows?:SourceLexicalPreviewRows};
type PlannedPage = {model: SheetModel; groups: Groups};
type PageResult = {pages: PlannedPage[]; warning?: string};

function reviewedModels(draft: PreviewProps["draft"], design: ResumeDesign, canonical: SheetModel, markedRows:MarkedPreviewRows=new Map(),lexicalRows:SourceLexicalPreviewRows=new Map()): SheetModel[] {
  const plan = applicableEditableFlowPlan({ ...draft, design });
  const segments = plan && resolveEditableFlowPlan(draft.children, plan);
  if (!segments) return [];
  const first = (rows: LayoutRow[], retain = false) =>
    rows.map((row, i) => i === 0 && !retain ? { ...row, before: 0 } : row);
  return segments.map((segment,index):SheetModel => {
    // This segment starts a distinct physical page. Override only its top
    // inset, using the same dimensions for hidden measurement and print.
    const base=segment.topInsetMm===undefined?canonical:(()=>{
      const [,right,bottom,left]=resolvePageMargins(design);
      const next=[segment.topInsetMm!,right,bottom,left].map(v=>v*mm+"px");
      return {...canonical,verticalInsets:(segment.topInsetMm!+bottom)*mm,
        style:{...canonical.style,padding:next.join(" "),"--inset-top":next[0]}};
    })();
    if (segment.mode === "single") {
      const rows=first(rowsFor(segment.main,design,false,true)), ordinary:SheetModel={...base,groups:[[],rows,[]]};
      const applicable=new Map(rows.flatMap(r=>{const proof=markedRows.get(r.id);return proof&&!r.inlineHeading&&!r.dates&&!r.trailing?.length&&!r.marker&&r.text===proof.runs.map(run=>run.text).join("")?[[r.id,proof] as const]:[];}));
      const lexical=new Map(rows.flatMap(r=>{const proof=lexicalRows.get(r.id);return proof&&!r.inlineHeading&&(!r.dates||proof.title)&&!r.trailing?.length&&r.text===proof.runs.map(run=>run.text).join("")?[[r.id,proof] as const]:[];}));
      if(!applicable.size&&!lexical.size)return ordinary;
      const corrected=rows.map(r=>{const p=applicable.get(r.id),l=lexical.get(r.id);return p?{...r,runs:p.runs,markedSourcePreview:true as const}:l?{...r,runs:l.runs,lexicalSourcePreview:true as const}:r;});
      return {...ordinary,groups:[[],corrected,[]],...(applicable.size?{markedPreviewRows:applicable}:{}),...(lexical.size?{lexicalPreviewRows:lexical}:{}),ordinaryDisplayModel:ordinary};
    }
    const lead = first(rowsFor(segment.lead, design,false,true));
    const left = first(rowsFor(segment.left, design,false,true), Boolean(lead.length));
    const right = first(rowsFor(segment.right, design,false,true), Boolean(lead.length));
    const ordinary:SheetModel={
      ...base,
      groups: [lead, left, right],
      reviewedColumns: segment.readingOrder,
      reviewedLeftPanel: !!segment.leftPanel,
      columnGeometry:segment,
      style: {
        ...base.style,
        ...reviewedColumnGridStyle(segment),
        ...(segment.leftPanel?{
          "--reviewed-left-panel-color":segment.leftPanel.color,
          "--reviewed-left-panel-start":(segment.leftPanel.startPt??0)*pt+"px",
          "--reviewed-left-panel-padding":segment.leftPanel.paddingPt.map(value=>value*pt+"px").join(" "),
        }:{}),
      },
    };
    const raw=plan![index],token=raw.mode==="columns"?applicableFirstDisplayBox(design,raw,segment.lead[0],segment.lead[1]):undefined;
    if(!token||lead[0]?.id!==token.firstId||lead[1]?.id!==token.nextId)return ordinary;
    const [,rightMm,bottomMm,leftMm]=resolvePageMargins(design);
    const next=[token.compensatedTopInsetMm,rightMm,bottomMm,leftMm].map(v=>v*mm+"px");
    const compactLead=lead.map((r,i)=>i===0?{...r,style:{...r.style,lineHeight:token.heightPt*pt+"px"}}:r);
    return {...ordinary,groups:[compactLead,left,right],verticalInsets:(token.compensatedTopInsetMm+bottomMm)*mm,
      style:{...ordinary.style,padding:next.join(" "),"--inset-top":next[0]},firstDisplayBox:token,ordinaryDisplayModel:ordinary};
  });
}

/** Even valid revision-bound tokens need actual loaded glyph and line-box
 * validation. If font/layout differs, ordinary reviewed flow remains safe. */
function measuredFirstDisplayBox(model:SheetModel,compact:HTMLElement,normal:HTMLElement):boolean{
 const token=model.firstDisplayBox;if(!token)return false;
 const ids=new Set([token.firstId,token.nextId]),[a,b]=measureParagraphMetrics(compact,undefined,ids),[x,y]=measureParagraphMetrics(normal,undefined,ids);
 if(!a||!b||!x||!y||a.id!==token.firstId||b.id!==token.nextId||a.id!==x.id||b.id!==y.id||
 ![a,b,x,y].every(m=>m.lineCount===1&&m.singleLine&&m.inkFace&&Number.isFinite(m.inkAscentPt)&&Number.isFinite(m.inkDescentPt)))return false;
 const close=(u:number,v:number,t=.05)=>Math.abs(u-v)<=t;
 return JSON.stringify(a.inkFace)===JSON.stringify(x.inkFace)&&JSON.stringify(b.inkFace)===JSON.stringify(y.inkFace)&&
 close(a.height,token.heightPt)&&close(x.height,token.normalHeightPt)&&close(a.sizePt!,x.sizePt!)&&close(b.sizePt!,y.sizePt!)&&
 a.height>=a.inkAscentPt!+a.inkDescentPt!+.25&&
 close(a.baseline,token.sourceFirstBaselinePt,.25)&&close(b.baseline,token.sourceNextBaselinePt,.25)&&
 close(a.baseline,x.baseline,.25)&&b.baseline-b.inkAscentPt!>=a.baseline+a.inkDescentPt!+.25&&
 a.baseline-a.inkAscentPt!>=0&&b.baseline+b.inkDescentPt!<=model.style.height/pt;
}

function selectPages(canonical: SheetModel, proposed: SheetModel[], container: HTMLElement, reviewed: boolean, vectorText=false): PageResult {
  const [base, ...allProbes] = Array.from(container.querySelectorAll<HTMLElement>(":scope > .resume-sheet"));
  const probes=allProbes.slice(0,proposed.length),fallback=allProbes.slice(proposed.length);
  const fits=({model,probe}:{model:SheetModel;probe?:HTMLElement})=>{
    if(!probe)return false;
    const [top, columns] = Array.from(probe.children) as HTMLElement[];
    // Natural heights only; every row must fit on its reviewed source page.
    // The additional 2 CSS px uses the same safety allowance as paginate().
    const columnsTop=columns.getBoundingClientRect().top;
    const regionHeight = Math.max(...Array.from(columns.children, el => el.getBoundingClientRect().bottom-columnsTop));
    const overflow = [top, ...Array.from(columns.children) as HTMLElement[]].some(el => el.scrollWidth > el.clientWidth + 1);
    const used = top.getBoundingClientRect().height + regionHeight;
    // The measured PDF capture and editor share this physical grid. A CSS
    // change that shifts the lead, shrinks either track or loses the end
    // inset must fall back rather than silently distort reviewed source flow.
    if(model.columnGeometry?.rightEndInsetPt!==undefined){
      const left=columns.querySelector<HTMLElement>(":scope > .sheet-main"),right=columns.querySelector<HTMLElement>(":scope > .sheet-side");
      const bounds=(element:HTMLElement)=>{const r=element.getBoundingClientRect();return {left:r.left/pt,right:r.right/pt};};
      if(!left||!right||!matchesReviewedColumnGeometry(model.columnGeometry,bounds(columns),bounds(top),bounds(left),bounds(right)))return false;
    }
    return !overflow && model.groups[1].length > 0 && (!model.reviewedColumns || model.groups[2].length > 0) &&
      fitsReviewedFlow(used, model.style.height - model.verticalInsets - 2);
  };
  let ordinaryIndex=0;
  const accepted:{model:SheetModel;probe:HTMLElement|undefined}[]=proposed.map((m,i)=>{
    if(!m.ordinaryDisplayModel)return {model:m,probe:probes[i]};
    const normal=fallback[ordinaryIndex++],candidate=probes[i];
    const markedOK=m.markedPreviewRows&&candidate?[...m.markedPreviewRows].every(([id,proof])=>{
      const found=[...candidate.querySelectorAll<HTMLElement>("[data-marked-source-preview]")].filter(b=>b.dataset.blockId===id);
      return found.length===1&&verifyMarkedPreviewRow(found[0],proof);
    }):undefined;
    const lexicalOK=m.lexicalPreviewRows&&candidate&&normal?[...m.lexicalPreviewRows].every(([id,proof])=>{
      const found=[...candidate.querySelectorAll<HTMLElement>("[data-lexical-source-preview]")].filter(b=>b.dataset.blockId===id);
      const previous=[...normal.querySelectorAll<HTMLElement>("[data-block-id]")].filter(b=>b.dataset.blockId===id);
      return found.length===1&&previous.length===1&&verifySourceLexicalPreviewRow(found[0],previous[0],proof);
    }):undefined;
    const valid=m.firstDisplayBox&&candidate&&normal?measuredFirstDisplayBox(m,candidate,normal):(markedOK===undefined||markedOK===true)&&(lexicalOK===undefined||lexicalOK===true)&&(markedOK===true||lexicalOK===true);
    return candidate&&normal&&valid&&fits({model:m,probe:candidate})?{model:m,probe:candidate}:{model:m.ordinaryDisplayModel,probe:normal};
  });
  if(!base)throw Error("Could not measure the resume.");
  if(proposed.length&&probes.length===proposed.length&&accepted.every(fits))return {pages:accepted.map(({model,probe})=>{
    if(!vectorText||!probe||!model.lexicalPreviewRows)return {model,groups:model.groups};
    const ids=new Set([...model.lexicalPreviewRows].filter(([,p])=>p.plainRagged).map(([id])=>id));
    if(!ids.size)return {model,groups:model.groups};
    const metrics=measureParagraphMetrics(probe,undefined,ids),paper=probe.getBoundingClientRect();
    const groups=model.groups.map(rows=>rows.map(row=>{
      const proof=model.lexicalPreviewRows?.get(row.id),metric=metrics.find(m=>m.id===row.id),block=Array.from(probe.querySelectorAll<HTMLElement>("[data-block-id]")).find(b=>b.dataset.blockId===row.id);
      if(!proof?.plainRagged||!proof.lineEnds||!metric?.actualWordLines||!block||!["paragraph","bullet"].includes(row.type)||row.runs.some(r=>r.href||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined))return row;
      const vector=sourceTextVector(row.text,metric.actualWordLines,metric,block.getBoundingClientRect(),paper,proof.lineEnds);
      return vector?{...row,sourceTextVector:vector}:row;
    })) as Groups;
    return {model,groups};
  })};
  return {
    pages: measurePages(canonical, base).map(groups => ({model: canonical, groups})),
    warning: reviewed ? "Reviewed source layout no longer fits · using normal flow" : undefined,
  };
}

function PageProbes({canonical, proposed, probe}: {canonical: SheetModel; proposed: SheetModel[]; probe: Ref<HTMLDivElement>}) {
  return <div ref={probe} aria-hidden="true" className="reviewed-flow-probes">
    <Sheet model={canonical} groups={canonical.groups} measure={() => {}} />
    {proposed.map((model, i) => <Sheet key={i} model={model} groups={model.groups} measure={() => {}} />)}
    {proposed.flatMap((model,i)=>model.ordinaryDisplayModel?[<Sheet key={"ordinary-"+i} model={model.ordinaryDisplayModel} groups={model.ordinaryDisplayModel.groups} measure={()=>{}}/>]:[])}
  </div>;
}

/** Measure only the actual validated regional pages. An overflow fallback,
 * stale plan or changed page membership supplies no regional evidence. */
export async function captureRegionParagraphMetrics(draft:PreviewProps["draft"],options:{provisional?:boolean;nativePitchInk?:boolean;nativeAdjacentInk?:boolean}={}):Promise<RegionParagraphMetric[]> {
 const design={...defaultDesign,...draft.design}, canonical=compose(draft.children,design,draft.photo),proposed=reviewedModels(draft,design,canonical,await loadMarkedPreviewRows(draft),await loadSourceLexicalPreviewRows(draft));
 if(!proposed.length)throw Error("Source regions require a complete reviewed flow.");
 const host=document.createElement("div");host.inert=true;host.setAttribute("aria-hidden","true");
 Object.assign(host.style,{position:"fixed",top:"0",left:"0",visibility:"hidden",pointerEvents:"none",zIndex:"-1"});document.body.append(host);
 const root=createRoot(host),probe=createRef<HTMLDivElement>();
 try {
  flushSync(()=>root.render(<PageProbes canonical={canonical} proposed={proposed} probe={probe}/>));
  for(const sheet of probe.current?.children??[])sheet.getBoundingClientRect();await document.fonts.ready;
  if(!probe.current)throw Error("Could not measure source regions.");
  const result=selectPages(canonical,proposed,probe.current,true);
  if(!options.provisional&&(result.warning||result.pages.length!==proposed.length))throw Error("Reviewed source regions overflow; keep ordinary editable flow.");
  const naturalPages=options.provisional?proposed.map(model=>{const measured=model.markedPreviewRows||model.lexicalPreviewRows?model.ordinaryDisplayModel??model:model;return {model:measured,groups:measured.groups};}):result.pages;
  flushSync(()=>root.render(<>{naturalPages.map(({model,groups},i)=><Sheet key={i} model={model} groups={groups}/>)}</>));
  return Array.from(host.querySelectorAll<HTMLElement>(".resume-sheet")).flatMap((sheet,i)=>measureParagraphMetrics(sheet,i,undefined,options.nativePitchInk===true,options.nativeAdjacentInk===true)) as RegionParagraphMetric[];
 }finally{root.unmount();host.remove();}
}

export async function capturePrintPages(draft: PreviewProps["draft"]) {
  const design = { ...defaultDesign, ...draft.design };
  const model = compose(draft.children, design, draft.photo);
  const proposed = reviewedModels(draft, design, model,await loadMarkedPreviewRows(draft),await loadSourceLexicalPreviewRows(draft));
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  Object.assign(host.style, { position: "fixed", top: "0", left: "0", visibility: "hidden", pointerEvents: "none", zIndex: "-1" });
  document.body.append(host);
  const root = createRoot(host);
  const probe = createRef<HTMLDivElement>();
  try {
    flushSync(() => root.render(<PageProbes canonical={model} proposed={proposed} probe={probe} />));
    // Trigger font resolution before waiting; document.fonts.ready can otherwise
    // resolve for the previous screen before these new nodes have laid out.
    for (const sheet of probe.current?.children ?? []) sheet.getBoundingClientRect();
    await document.fonts.ready;
    const remoteNames = usedRemoteFamilies(draft.design?.font, draft.children, draft.design?.typography?.date?.font, draft.design?.typography?.emphasisFont);
    const failed = remoteNames.find((name) => [...document.fonts].some((face) =>
      face.status === "error" && face.family.replace(/^["']|["']$/gu, "") === name + " Resume"));
    if (failed) throw Error("Could not load " + failed + " for the PDF. Try again or choose a different family.");
    if (!probe.current) throw Error("Could not measure the resume.");
    const {pages} = selectPages(model, proposed, probe.current, Boolean(design.flowPlan),true);
    flushSync(() => root.render(<>{pages.map(({model, groups}, i) => <Sheet key={i} model={model} groups={groups} />)}</>));
    return Array.from(host.querySelectorAll<HTMLElement>(".resume-sheet"), measurePrintPage);
  } finally {
    root.unmount();
    host.remove();
  }
}

export default function Preview({
  draft,
  selectedId,
  onSelect,
  onCopyBlock,
  readonly = false,
  publicPages = false,
  pageNavigation = false,
  zoomOverride,
  onZoomChange,
}: PreviewProps) {
  const design: ResumeDesign = {
    font: "Instrument Sans",
    gap: 14,
    size: 11,
    color: "#006b58",
    align: "left",
    margin: 16,
    paper: "A4",
    ...draft.design,
  };
  const letter = design.paper === "Letter";
  const model = useMemo(
    () => compose(draft.children, design, draft.photo),
    [draft.children, draft.design, draft.photo],
  );
  const markedKey=useMemo(()=>markedPreviewKey(draft),[draft.children,draft.design,draft.photo]);
  const [markedState,setMarkedState]=useState<{key:string;rows:MarkedPreviewRows}|null>(null);
  useLayoutEffect(()=>{
    if(!markedKey)return;
    let current=true;
    void loadMarkedPreviewRows(draft).then(rows=>{if(current)setMarkedState({key:markedKey,rows});});
    return ()=>{current=false;};
  },[markedKey]);
  const markedPending=!!markedKey&&markedState?.key!==markedKey;
  const markedRows=markedState?.key===markedKey?markedState.rows:undefined;
  const lexicalKey=useMemo(()=>sourceLexicalPreviewKey(draft),[draft.children,draft.design,draft.photo]);
  const [lexicalState,setLexicalState]=useState<{key:string;rows:SourceLexicalPreviewRows}|null>(null);
  useLayoutEffect(()=>{
    if(!lexicalKey)return;
    let current=true;
    void loadSourceLexicalPreviewRows(draft).then(rows=>{if(current)setLexicalState({key:lexicalKey,rows});});
    return ()=>{current=false;};
  },[lexicalKey]);
  const lexicalPending=!!lexicalKey&&lexicalState?.key!==lexicalKey;
  const lexicalRows=lexicalState?.key===lexicalKey?lexicalState.rows:undefined;
  const proposed = useMemo(() => reviewedModels(draft, design, model,markedRows,lexicalRows), [model,markedRows,lexicalRows]);
  const { width, height } = model.style;
  const fontFamilyKey = JSON.stringify(usedRemoteFamilies(design.font, draft.children, design.typography?.date?.font, design.typography?.emphasisFont));
  const [fontStatus, setFontStatus] = useState<{ key: string; unavailable: string[] } | null>(null);
  const fontWarning = fontStatus?.key === fontFamilyKey && fontStatus.unavailable.length > 0;
  const fontPending = fontFamilyKey !== "[]" && fontStatus?.key !== fontFamilyKey;
  const probe = useRef<HTMLDivElement>(null);
  const viewport = useRef(null);
  const [{pages, warning}, setPageResult] = useState<PageResult>({pages: [{model, groups: [[], [], []]}]});
  const [{ width: viewWidth, height: viewHeight }, setViewport] = useState({
    width: 0,
    height: 0,
  });
  const [activePage,setActivePage]=useState(0);
  const currentPage=Math.min(activePage,Math.max(0,pages.length-1));
  function goToPage(index:number){
    const container=viewport.current as HTMLDivElement|null;
    const target=container?.querySelectorAll<HTMLElement>(".preview-frame")[index];
    if(!container||!target)return;
    setActivePage(index);
    container.scrollTo({top:container.scrollTop+target.getBoundingClientRect().top-container.getBoundingClientRect().top,behavior:"auto"});
  }
  const [localZoom, setLocalZoom] = useState<number | null>(null);
  const [zoomAnimated, setZoomAnimated] = useState(false);
  const zoom = zoomOverride === undefined ? localZoom : zoomOverride;
  const setZoom = onZoomChange ?? setLocalZoom;

  useLayoutEffect(() => {
    const element = viewport.current as HTMLDivElement | null;
    if (!element) return;
    const setSize = ({ width, height }: { width: number; height: number }) => {
      if (!width) return; // Don't clear the last painted pages when the mobile panel is hidden.
      setViewport((before) => before.width === width && before.height === height ? before : { width, height });
    };
    setSize({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (viewWidth <= 0) return;
    const frame = requestAnimationFrame(() => setZoomAnimated(true));
    return () => cancelAnimationFrame(frame);
  }, [viewWidth > 0]);

  useLayoutEffect(() => {
    const container = probe.current;
    if (!container) return;
    function refresh() {
      if (!container) return;
      setPageResult(selectPages(model, proposed, container, Boolean(design.flowPlan),true));
    }
    refresh();
    const observer = new ResizeObserver(refresh);
    for (const sheet of container.children) observer.observe(sheet);
    document.fonts.addEventListener("loadingdone", refresh);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", refresh);
    };
  }, [model, proposed, fontStatus]);

  useLayoutEffect(() => {
    let current = true;
    const names: string[] = JSON.parse(fontFamilyKey);
    if (!names.length) return;
    void (async () => {
      const result = await Promise.allSettled(names.map(previewRemoteFont));
      if (!current) return;
      for (const sheet of probe.current?.children ?? []) sheet.getBoundingClientRect();
      await document.fonts.ready;
      if (!current) return;
      const failedFaces = [...document.fonts].filter((face) => face.status === "error");
      const unavailable = names.filter((name, index) => result[index].status === "rejected" ||
        failedFaces.some((face) => face.family.replace(/^["']|["']$/gu, "") === name + " Resume"));
      setFontStatus({ key: fontFamilyKey, unavailable });
    })();
    return () => { current = false; };
  }, [fontFamilyKey]);

  const fitWidth = (viewWidth - (publicPages ? 12 : viewWidth > 600 ? 112 : 32)) / width;
  // Taller screens can show whole pages. Keep short laptop layouts legible.
  const fitHeight =
    !publicPages && viewWidth > 600 ? Math.max(0.72, (viewHeight - 5) / height) : 1;
  const fit = Math.min(1, fitHeight, Math.max(0.1, fitWidth));
  const scale = zoom ?? fit;
  const changeZoom = (delta: number) =>
    setZoom(Math.max(0.2, Math.min(2, +(scale + delta).toFixed(2))));
  const paper = (page: PlannedPage, interactive: boolean) => (
    <Sheet
      model={page.model}
      groups={page.groups}
      scale={interactive ? scale : undefined}
      selectedId={selectedId}
      headings={publicPages}
      onCopyBlock={interactive ? onCopyBlock : undefined}
      onSelect={interactive && !readonly ? onSelect : undefined}
    />
  );
  return (
    <div className={publicPages ? "resume-preview public-pages" : "resume-preview"} data-zoom-animated={zoomAnimated || undefined} data-marked-preview-pending={markedPending||undefined} data-source-lexical-preview-pending={lexicalPending||undefined}>
      {!publicPages && <div
        className="preview-bar"
        style={{ maxWidth: Math.max(width * fit, 340) }}
      >
        <span>
          Layout preview · {design.paper} &nbsp;/&nbsp; {pages.length}{" "}
          {pages.length === 1 ? "page" : "pages"}
        </span>
        <span className="preview-fit" aria-live="polite">
          {fontWarning ? "Selected font unavailable · preview uses a fallback"
            : fontPending ? "Loading Google Fonts…"
            : markedPending||lexicalPending ? "Verifying source spacing…"
            : warning ? warning
            : model.pageBreaksSuppressed ? "Section breaks require a one-column layout"
            : pages.length === 1
            ? "Fits on one page"
            : "Flows to page " + pages.length}
        </span>
        <div className="preview-zoom">
          <Button
            variant="ghost"
            type="button"
            aria-label="Zoom out"
            disabled={scale <= 0.2}
            onClick={() => changeZoom(-0.1)}
          >
            <Minus size={16} />
          </Button>
          <Button
            variant="ghost"
            type="button"
            title="Reset zoom"
            aria-label={`${Math.round(scale * 100)}% · Reset zoom`}
            onClick={() => setZoom(null)}
          >
            {Math.round(scale * 100)}%
          </Button>
          <Button
            variant="ghost"
            type="button"
            aria-label="Zoom in"
            disabled={scale >= 2}
            onClick={() => changeZoom(0.1)}
          >
            <Plus size={16} />
          </Button>
        </div>
      </div>}
      {pageNavigation&&<div className="import-preview-pagination" aria-label="Candidate pages">
        <Button variant="ghost" type="button" aria-label="Previous candidate page" disabled={currentPage===0} onClick={()=>goToPage(currentPage-1)}>‹</Button>
        <span aria-live="polite">Page {currentPage+1} of {pages.length}</span>
        <Button variant="ghost" type="button" aria-label="Next candidate page" disabled={currentPage>=pages.length-1} onClick={()=>goToPage(currentPage+1)}>›</Button>
      </div>}
      <div className="preview-scroll" ref={viewport} onScroll={pageNavigation?event=>{
        const area=event.currentTarget;
        const top=area.getBoundingClientRect().top;
        const frames=[...area.querySelectorAll<HTMLElement>(".preview-frame")];
        const index=frames.findIndex(frame=>frame.getBoundingClientRect().bottom>top+10);
        if(index>=0)setActivePage(index);
      }:undefined}>
        {viewWidth > 0 &&
          pages.map((page, i) => (
            <div
              className="preview-frame"
              key={i}
              aria-label={publicPages ? "Page " + (i + 1) + " of " + pages.length : undefined}
              role={publicPages ? "group" : undefined}
              style={{ width: width * scale, height: height * scale }}
            >
              {paper(page, true)}
            </div>
          ))}
      </div>
      {createPortal(
        <>
          <style>{`@page {size: ${letter ? "letter" : "A4"}; margin: 0;}`}</style>
          <PageProbes canonical={model} proposed={proposed} probe={probe} />
          <div className="paper-output" aria-hidden="true">
            {pages.map((page, i) => (
              <React.Fragment key={i}>{paper(page, false)}</React.Fragment>
            ))}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}

// Reuse the template's typography for continuous writing, including empty slots.
// The paginated preview remains the authority for positioning and page breaks.
export function writingRows(draft:ResumeDraft){
 function slots(nodes:ResumeNode[]):ResumeNode[]{
  return nodes.map(n=>({...n,...(!n.text.trim()&&n.type!=="list"?{text:"…",richText:undefined}:{}),children:n.children&&slots(n.children)}))
 }
 return new Map(rowsFor(slots(draft.children),{...defaultDesign,...draft.design},false,false).map(row=>[row.id,row]));
}
