import {inlineHeadingPairsForRegion} from "../domain/inline-heading.ts";
import {portableInlineHeadingCommand} from "./inline-heading.ts";
import { resumeRowMetrics, resumeRowLeading } from "../domain/row-metrics.ts";
import { supportsTrailingDetail, trailingDetailRuns, resolveTrailingDetailTypography } from "../domain/trailing-detail.ts";
import { resolveDateTypography } from "../domain/date-typography.ts";
import { plainInlineText, richTextForNode, safeHref, safeInlineColor } from "../domain/rich-text.ts";
import { roleParts, supportsDateRow } from "../domain/role-parts.ts";
import { semanticTypographySchema } from "../domain/date-typography-schema.ts";
import { edgeMarginMm, nameSizePt, resolvePageMargins } from "../domain/page-design.ts";
import { isResumeFont } from "../fonts/catalog.ts";
import {historicalPortableFamilies} from "../fonts/historical.ts";
import { layoutIds, layouts } from "../templates/index.ts";
import type { ResumeDesign, ResumeDraft, ResumeNode, ResumeNodeType, RichTextRun, ListStyle, Typography } from "../domain/types.ts";
import { z } from "zod";

import { portableFontCommand,portableRowFont,portableReferencedFamilies,portableRowWeight,portableLicensePath,loadPortableFonts,type PortableFontFetcher,type PortableFonts } from "./portable-fonts.ts";
import { portableLineBox, portableFaceMetrics, portableEditorLineBox } from "./font-linebox.ts";
import {nativeFirstDisplayBox,type NativeDisplayProjection} from "./display-linebox.ts";
import {portableWholeWordFlowCommand} from "./whole-word-flow.ts";
import {portableLeadBaselineGapCommand,validPortableLeadBaselineGap} from "./lead-baseline-gap.ts";
import { portableJpeg, portablePortraitPath } from "./portable-portrait.ts";
import { applicableEditableFlowPlan, resolveEditableFlowPlan,type ThirdLeadBaseline } from "../domain/flow-layout.ts";
import {portableHangingMarkerCommand} from "./hanging-marker.ts";
import {portablePlainDetailCommand,portableStyledDetailCommand} from "./trailing-detail.ts";
import {projectReviewedLatexMarkedSpacing,unavailableMarkedLatex} from "./marked-source-spacing.ts";
import {portableInlineSpaceCommand} from "./inline-space.ts";
import {portableInlineSizeCommand} from "./inline-size.ts";
import { portableFlowCommands,portablePanelCommands,portableOffsetPanelCommand,portableTopInsetCommand,portableFlowInsetCommand,portablePanelInsetCommand,portableOffsetPanelInsetCommand } from "./portable-flow.ts";

// This portable profile carries only the global design. Imported document
// bodies, private content, and TeX instructions never enter the application.
const marker = "% resume-ai/design-v1 ";
// Fixed, executable semantic commands in the portable source (not a hidden data
// payload). The importer may recognize this exact vocabulary without evaluating TeX.
const portableCommands=String.raw`\newcommand{\ResumeAIHeader}[1]{#1}
\newcommand{\ResumeAISection}[1]{#1}
\newcommand{\ResumeAIExperienceSection}[1]{#1}
\newcommand{\ResumeAIEmployer}[2]{#1\hfill {#2}}
\newcommand{\ResumeAIRole}[2]{#1\hfill {#2}}
\newcommand{\ResumeAIBullet}[1]{\textbullet{} #1}`;
const profile = z.strictObject({
  layout: z.enum(layoutIds).optional(),
  font: z.string().max(101).refine(isResumeFont),
  size: z.number().min(8).max(20),
  gap: z.number().min(0).max(40),
  margin: z.number().min(6).max(35),
  marginTop: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  marginRight: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  marginBottom: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  marginLeft: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  nameSize: z.number().min(nameSizePt.min).max(nameSizePt.max).optional(),
  typography: semanticTypographySchema.optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  align: z.enum(["left", "center"]),
  paper: z.enum(["A4", "Letter"]),
});

export function importTemplate(source: unknown): ResumeDesign {
  if (typeof source !== "string")
    throw new Error("Expected a LaTeX source string");
  const header = source
    .slice(0, 1025)
    .split(/\r?\n/, 1)[0]
    .replace(/^\uFEFF/, "");
  if (header.length > 1024 || !header.startsWith(marker)) {
    throw new Error("Expected a resume-ai/design-v1 header on the first line");
  }
  try {
    return profile.parse(JSON.parse(header.slice(marker.length)));
  } catch {
    throw new Error("Invalid resume-ai template settings");
  }
}

const escaped: Readonly<Record<string, string>> = {
  "\\": "\\textbackslash{}",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
};
function escapeText(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\x00-\x09\x0b-\x1f\x7f]/g, " ")
    .replace(/[\\{}%$#&_~^]/g, (c) => escaped[c] ?? "\\" + c)
    .replaceAll("\n", "\\par\n");
}

function renderRuns(runs: readonly RichTextRun[], emphasisCmd?: string): string {
  // xcolor's leading-space suppression can discard an authored word break
  // at a scoped color boundary. Emit one native control-space only when the
  // next colored run actually begins with an interword gap on this line.
  // The space stays inside its existing font/mark/link scope, and remains
  // ordinary editable glue (no fixed distance or nonbreaking character).
  let lineHasText=false, previousEndsSpace=false;
  const bodies=runs.map((run) => run.text.replace(/\r\n?/g, "\n").split("\n").map((chunk,index) => {
    if(index){lineHasText=false;previousEndsSpace=false;}
    if (!chunk) return "";
    if(chunk===" "&&run.spacePt!==undefined){previousEndsSpace=true;return String.raw`\ResumeAIRunSpace{${Number(run.spacePt.toFixed(4))}bp}`; }
    const ink=safeInlineColor(run.color);
    const inlineSize=typeof run.sizePt==="number"&&Number.isFinite(run.sizePt)&&run.sizePt>=6&&run.sizePt<=60?run.sizePt:undefined;
    const boundary=Boolean((ink||inlineSize)&&lineHasText&&!previousEndsSpace&&/^ +/u.test(chunk));
    let text = boundary ? "\\ "+escapeText(chunk.replace(/^ +/u,"")) : escapeText(chunk);
    if(chunk.trim())lineHasText=true;
    previousEndsSpace=/\s$/u.test(chunk);
    if (run.bold) text = emphasisCmd ? `{${emphasisCmd} ${text}}` : "\\textbf{" + text + "}";
    if (run.italic) text = "\\textit{" + text + "}";
    if (run.underline) text = "\\uline{" + text + "}";
    if (run.strike) text = "\\sout{" + text + "}";
    if(ink)text=String.raw`\textcolor[HTML]{${ink.slice(1).toUpperCase()}}{${text}}`;
    if(inlineSize!==undefined)text=String.raw`\ResumeAIRunSize{${fontSizeLength(inlineSize)}}{${text}}`;
    return text;
  }));
  const linked=(href:string,body:string)=>{
    const target=href.replace(/[{}^~$]/g,ch=>"%"+ch.charCodeAt(0).toString(16).toUpperCase()).replace(/[%#&_]/g,ch=>"\\"+ch);
    return "\\href{"+target+"}{"+body+"}";
  };
  const parts:string[]=[];
  for(let i=0;i<runs.length;){
    const href=safeHref(runs[i].href);
    if(!href){parts.push(bodies[i++].join("\\par\n"));continue;}
    let end=i+1;
    while(end<runs.length&&safeHref(runs[end].href)===href)end++;
    const group=runs.slice(i,end);
    // Reviewed glue is part of a contiguous native hyperlink, never alone.
    if(group.some(run=>run.spacePt!==undefined)){
      let line="";
      for(const body of bodies.slice(i,end))for(let j=0;j<body.length;j++){
        if(j){parts.push(line?linked(href,line):"", "\\par\n");line="";}
        line+=body[j];
      }
      if(line)parts.push(linked(href,line));
    }else for(let j=i;j<end;j++)parts.push(bodies[j].map(chunk=>chunk?linked(href,chunk):"").join("\\par\n"));
    i=end;
  }
  return parts.join("");
}

type Metric = readonly [scale: number, spacing: number, leading: number, bold?: boolean];
const metrics = new Map<ResumeNodeType, Metric>([
  ["header", [2.45, 0, 1.12, true]],
  ["section", [1.29, 1.45, 1.18, true]],
  ["subtitle", [1.22, 0.48, 1.36, true]],
  ["contact", [0.95, 0.45, 1.36]],
  ["role", [1.08, 0.92, 1.36, true]],
  ["bullet", [1, 0.5, 1.36]],
  ["paragraph", [1, 0.48, 1.36]],
]);
const length = (n: number) => Number(n.toFixed(3)) + "bp";
// PDF source evidence and reviewed typography preserve four physical decimal
// places. Do not round an exact font advance onto the wrong side of a line
// boundary; retain this precision for font sizes only, not layout geometry.
const fontSizeLength=(n:number)=>Number(n.toFixed(4))+"bp";

export function latex(draft: Pick<ResumeDraft, "children" | "design">): string {
  return renderLatex(draft);
}

/**
 * Editable standalone source, conditional on exact locally available pinned
 * static font files. This never changes the legacy latex() or ZIP contract.
 * TeX must find these literal filenames (for example in its TTFONTS search
 * path). Arbitrary installed families with the same name are not equivalent.
 */
export async function latexInstalledSource(draft: Pick<ResumeDraft,"children"|"design"|"photo">,fetcher?:PortableFontFetcher):Promise<string>{
  if(draft.photo&&draft.design.layout&&layouts[draft.design.layout]?.photo)
    throw Error("Standalone source does not include required portrait assets");
  const requested=portableReferencedFamilies(draft),bundled=await loadPortableFonts(draft,fetcher);
  if(requested.some(family=>!bundled.families.some(face=>face.family===family)))
    throw Error("Standalone source requires pinned local font files for every referenced family");
  const hashes=await Promise.all(bundled.files.filter(([path])=>path.endsWith(".ttf")).map(async([path,bytes])=>{
    const digest=await crypto.subtle.digest("SHA-256",bytes);
    return path.slice("fonts/".length)+" SHA-256 "+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
  }));
  return renderLatex(draft,true,false,bundled,hashes);
}

function documentProfile(design:Partial<ResumeDesign>){
  // The versioned global template profile contains no source membership IDs.
  const {flowPlan:_flow,nativeDisplayBaselines:_native,nativeAdvanceWitnesses:_advance,nativeMixedBaselines:_mixed,nativePitchWitness:_pitch,nativeAuthoredRegions:_regions,nativePdfAdjacent:_adjacent,nativeStyledBlanks:_styled,...ordinary}=design;
  return profile.parse(ordinary);
}
function renderLatex(draft: Pick<ResumeDraft, "children" | "design"> & Partial<Pick<ResumeDraft,"photo">>, portable = false, hasPortrait = false, bundledFonts?:PortableFonts,installedFontHashes?:readonly string[]): string {
  const design = documentProfile(draft.design);
  const plan=portable&&!hasPortrait&&applicableEditableFlowPlan(draft);
  const segments=plan?resolveEditableFlowPlan(draft.children,plan):undefined;
  const nativeColumns=segments?.some(s=>s.mode==="columns"&&s.readingOrder==="left-first");
  const nativePanels=segments?.some(s=>s.mode==="columns"&&s.readingOrder==="left-first"&&s.leftPanel);
  const nativePanelOffsets=segments?.some(s=>s.mode==="columns"&&s.readingOrder==="left-first"&&(s.leftPanel?.startPt??0)>0);
  const [top,right,bottom,left]=resolvePageMargins(design);
  const nativeTop=segments?.some(s=>s.topInsetMm!==undefined&&s.topInsetMm!==top);
  const hasExplicitDividers = (nodes: readonly ResumeNode[]): boolean =>
    nodes.some(n => !n.hidden && (Boolean(n.dividerAfter) || Boolean(n.children && hasExplicitDividers(n.children))));
  const suppressDefaultContactRule = hasExplicitDividers(draft.children);
  let suppressFirstGap=false, insideReviewedFlow=false;
  // Only ordinary authored single-column preset identity rows share the
  // layout-free editor line box. Never project source-reviewed placement or
  // continue this projection once the first body row has been reached.
  const ordinaryTemplateLead=portable&&design.layout!==undefined&&layouts[design.layout]?.family==="single"&&
    !hasPortrait&&!draft.design.flowPlan&&!draft.design.nativeDisplayBaselines&&!draft.design.nativeAdvanceWitnesses&&
    !draft.design.nativeMixedBaselines&&!draft.design.nativePitchWitness&&!draft.design.nativeAuthoredRegions&&
    !draft.design.nativePdfAdjacent&&!draft.design.nativeStyledBlanks;
  let inTemplateLead=ordinaryTemplateLead;
  const fonts = new Set([design.font]);
  // Fontspec constructs a font family once per effective selection, not once
  // per rendered row. The literal declarations are editable and the bounded
  // reimport parser recognizes them as static font switches, never executes.
  const fontAliases=new Map<string,string>();
  const letters=(index:number):string=>index<26?String.fromCharCode(65+index):letters(Math.floor(index/26)-1)+String.fromCharCode(65+index%26);
  const fontCommand = (command:"fontspec"|"setmainfont", font:string,weight=400) => {
    if(!portable)return "\\"+command+"{"+font+"}";
    const selection=portableFontCommand(command,font,bundledFonts,weight,Boolean(installedFontHashes));
    if(command==="setmainfont")return selection;
    if(!fontAliases.has(selection))fontAliases.set(selection,"ResumeAIFace"+letters(fontAliases.size));
    return "\\"+fontAliases.get(selection)!;
  };
  const rows: string[] = [];
  let keepPrevious=false;
  type NativeDisplayToken=NativeDisplayProjection&{firstId:string;nextId:string};
  type DisplayRow={at:number;box:{height:number;depth:number};before:number;body:string;left:boolean};
  let nativeDisplayRows:Map<string,DisplayRow>|undefined;
  const boxRule=(box:{height:number;depth:number})=>String.raw`\rule[-${length(box.depth)}]{0bp}{${length(box.height+box.depth)}}`;
  let pairs=new Map<string,ResumeNode>(),consumed=new Set<string>();
  const beginInlineRegion=(nodes:readonly ResumeNode[],allow=true)=>{
    pairs=allow?inlineHeadingPairsForRegion(nodes):new Map();consumed=new Set();
  };
  function visit(node: ResumeNode, inherited: ResumeDesign, root = false, inheritedTypography:Typography={}, inheritedList?:ListStyle,inheritedCounter?:{value:number}) {
    if (node.hidden) return;
    const style = profile.parse({ ...inherited, ...node.style });
    const typography=portable?{...inheritedTypography,...node.typography}:node.typography??{};
    const typographyFont=typography.font;
    const list = node.type==="list"?{...inheritedList,...node.listStyle}:inheritedList;
    const bulletStyle={...list,...node.listStyle};
    const counter=node.type==="list"?{value:0}:inheritedCounter;
    const bounded = (value: unknown, min: number, max: number) =>
      typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
    const legacy = metrics.get(node.type) ?? [1, 0.48, 1.36, false];
    const shared = resumeRowMetrics[node.type] ?? resumeRowMetrics.paragraph;
    const [scale, spacing] = portable ? shared : legacy;
    const leading = portable ? bounded(typography.lineHeight,1,3) ?? resumeRowLeading(node.type) : legacy[2];
    const weight = portable ? portableRowWeight(node.type,typography.weight) : 400;
    const bold = portable ? weight>=600 : legacy[3];
    const size = (portable?bounded(typography.size,6,60):node.typography?.size) ??
      (node.type === "header" ? style.nameSize : undefined) ?? style.size * scale;
    // Match ordinary CSS bullet padding and an independently reviewed marker
    // inset. Physical marker inset is distinct from relative body indent;
    // preserve native reflow rather than positioning text at source coordinates.
    const markerKinds={bullet:"•",circle:"◦",square:"▪",dash:"–",none:""} as const;
    const markerKind=bulletStyle.marker??"bullet";
    const validMarker=markerKind==="decimal"||Object.hasOwn(markerKinds,markerKind);
    const bulletIndent=bounded(bulletStyle.indent,0,8)??(markerKind==="none"?0:markerKind==="decimal"?1.9:1.15);
    const markerInset=markerKind==="none"?0:bounded(bulletStyle.markerInset,0,30)??size*.1;
    const hanging=portable&&node.type==="bullet"&&validMarker&&
      (bulletStyle.indent===undefined||bounded(bulletStyle.indent,0,8)!==undefined)&&
      (bulletStyle.markerInset===undefined||bounded(bulletStyle.markerInset,0,30)!==undefined);
    const indentLength=Number(bulletIndent.toFixed(6))+"em",markerLength=length(markerInset);
    const accent = node.type === "section" || node.type === "subtitle" || (portable&&node.type==="experience");
    const localColor = portable&&typeof typography.color==="string"&&/^#[0-9a-f]{6}$/iu.test(typography.color)?typography.color:node.style?.color;
    const color = localColor ?? (accent ? style.color : node.type === "contact" ? "#455b57" : "#172c29");
    const emphasisFamily = design.typography?.emphasisFont && isResumeFont(design.typography.emphasisFont) ? design.typography.emphasisFont : undefined;
    const render = (runs:readonly RichTextRun[], empCmd?:string) => renderRuns(portable&&(typography.underline||typography.strike)?
      runs.map(run=>({...run,...(typography.underline?{underline:true}:{}),...(typography.strike?{strike:true}:{})})):runs, empCmd);
    if (node.text.trim()&&!consumed.has(node.id)) {
      const explicitBreak=!insideReviewedFlow&&root&&node.type==="section"&&node.pageBreakBefore&&rows.length;
      if(explicitBreak)rows.push(String.raw`\newpage`);
      else if(portable&&keepPrevious)rows.push(String.raw`\nopagebreak[4]`);
      keepPrevious=portable&&["header","section","subtitle","experience","role"].includes(node.type);
      fonts.add(style.font);
      const align=portable?typography.align??style.align:style.align;
      const alignment=align==="center"?"\\centering":align==="right"?"\\raggedleft":align==="justify"?"":"\\raggedright";
      const detailToken=resolveTrailingDetailTypography(node.trailingDetail?.typography);
      const detailRuns=supportsTrailingDetail(node.type)?trailingDetailRuns(node.trailingDetail).map(run=>({...run,
        ...(detailToken.size!==undefined?{sizePt:detailToken.size}:{}),...(detailToken.color?{color:detailToken.color}:{})})):[];
      const trailing = render(detailRuns);
      const parts = !trailing && supportsDateRow(node.type) ? (() => {
        const runs = richTextForNode(node);
        const split = roleParts(plainInlineText(runs), runs, node.dates);
        return node.type === "role" || split.dates.length ? split : null;
      })() : null;
      const rowTabWidth = bounded(typography.tabWidth, 12, 240);
      const rawNodeRuns = parts ? parts.title : richTextForNode(node);
      const empIsBundled = portable && Boolean(bundledFonts?.families.some(f => f.family === emphasisFamily));
      const empCmd = emphasisFamily && emphasisFamily !== (portable ? (portableRowFont(style.font, typographyFont) ?? style.font) : style.font) && rawNodeRuns.some(r => r.bold)
        ? (() => { fonts.add(emphasisFamily); return fontCommand("fontspec", emphasisFamily, 700) + (empIsBundled ? "" : "\\bfseries"); })()
        : undefined;
      const renderTabTitle = (runs: readonly RichTextRun[]) => {
        const full = runs.map(r => r.text).join("");
        const tabAt = full.indexOf("\t");
        if (rowTabWidth === undefined || tabAt <= 0 || full.indexOf("\t", tabAt + 1) >= 0 || full.includes("\n")) return render(runs, empCmd);
        const left: RichTextRun[] = [], right: RichTextRun[] = [];
        let cursor = 0;
        for (const r of runs) {
          const end = cursor + r.text.length;
          if (end <= tabAt) left.push(r);
          else if (cursor >= tabAt + 1) right.push(r);
          else {
            const a = r.text.slice(0, tabAt - cursor), b = r.text.slice(tabAt + 1 - cursor);
            if (a) left.push({ ...r, text: a });
            if (b) right.push({ ...r, text: b });
          }
          cursor = end;
        }
        return String.raw`\makebox[${length(rowTabWidth)}][l]{${render(left, empCmd)}}${render(right, empCmd)}`;
      };
      const title = !parts && !trailing ? renderTabTitle(rawNodeRuns) : render(rawNodeRuns, empCmd);
      const h=pairs.get(node.id),ht=h?.typography??{},ha=ht.align??design.align;
      // TeX normal paragraph fill stretches only non-final lines; the
      // literal inline heading shares the naturally ragged final line.
      const inline=portable&&h&&ha==="left"&&(align==="left"||align==="justify")?h:undefined;
      let inlineText="";
      let nativeInlineFace:{font:string;weight:number;italic:boolean;runs:readonly RichTextRun[]}|undefined;
      if(inline){
        consumed.add(inline.id);keepPrevious=true;
        const hs=bounded(ht.size,6,60)??design.size*(resumeRowMetrics.section??resumeRowMetrics.paragraph)[0];
        const hw=portableRowWeight("section",ht.weight),hl=bounded(ht.lineHeight,1,3)??resumeRowLeading("section");
        const hf=portableRowFont(design.font,ht.font)??design.font;
        const hc=safeInlineColor(ht.color)??design.color;
        const tr=bounded(ht.letterSpacing,-2,6)??(!design.layout?-.02*hs:0);
        const tracking=tr===0?"":String.raw`\addfontfeatures{LetterSpace=${Number((100*tr/hs).toFixed(4))}}`;
        const face=fontCommand("fontspec",hf,hw);fonts.add(hf);
        const series=hw>=600&&!(bundledFonts?.families.some(f=>f.family===hf))?"\\bfseries":"\\mdseries";
        const shape=ht.italic?"\\itshape":"\\upshape";
        const runs=richTextForNode(inline).map(r=>({...r,...(ht.underline?{underline:true}:{}),...(ht.strike?{strike:true}:{})}));
        nativeInlineFace={font:hf,weight:hw,italic:!!ht.italic,runs};
        inlineText=String.raw`\ResumeAIInlineHeading{${face}\fontsize{${fontSizeLength(hs)}}{${length(hs*hl)}}\selectfont${series}${shape}${tracking}\color[HTML]{${hc.slice(1)}}\setlength{\spaceskip}{\fontdimen2\font}${renderRuns(runs)}}`;
      }
      const date = parts && renderRuns(parts.dates);
      const dateType = resolveDateTypography(design.typography?.date, size);
      const dateFont = date && dateType.font;
      if (dateFont) fonts.add(dateFont);
      const roleFont = portable ? (portableRowFont(style.font,typographyFont) ?? style.font) :
        parts && isResumeFont(node.typography?.font) ? node.typography.font : style.font;
      fonts.add(roleFont);
      const detailFont=detailToken.font??roleFont,detailWeight=detailToken.weight??weight;
      let styledTrailing=trailing;
      if(trailing&&(detailToken.font!==undefined||detailToken.weight!==undefined||detailToken.italic!==undefined)){
        const independentFace=detailToken.font!==undefined||detailToken.weight!==undefined;
        const bundledFace=portable&&bundledFonts?.families.some(f=>f.family===detailFont);
        const face=independentFace?fontCommand("fontspec",detailFont,detailWeight):"";
        const series=independentFace?(bundledFace?"\\fontseries{m}":detailWeight>=600?"\\fontseries{b}":"\\fontseries{m}"):"";
        const shape=detailToken.italic!==undefined||independentFace?
          String.raw`\fontshape{${(detailToken.italic??typography.italic)?"it":"n"}}`:"";
        if(independentFace)fonts.add(detailFont);
        styledTrailing=String.raw`${face}${series}${shape}\selectfont ${trailing}`;
      }
      const styledDate = date
        ? String.raw`${portable?fontCommand("fontspec",dateFont||roleFont,400):dateFont?fontCommand("fontspec",dateFont):""}\fontseries{m}\fontshape{${dateType.italic ? "it" : "n"}}\fontsize{${(portable?fontSizeLength:length)(dateType.size)}}{${length(dateType.size * 1.4)}}\selectfont ${dateType.color||portable?String.raw`\color[HTML]{${(dateType.color??localColor??"#455b57").slice(1)}}`:""}${date}`
        : "";
      const detailCommand=node.type==="paragraph"&&!node.trailingDetail?.href&&!Object.keys(detailToken).length?"ResumeAIPlainTrailingDetail":"ResumeAIStyledTrailingDetail";
      const text = styledDate?title+"\\hfill {"+styledDate+"}":trailing?
        (portable?"\\"+detailCommand+"{"+title+"}{"+styledTrailing+"}":title+"\\hfill {"+styledTrailing+"}"):title;
      if(node.type==="bullet"&&counter)counter.value++;
      const marker=markerKind==="decimal"?String(counter?.value??1)+".":validMarker?markerKinds[markerKind as keyof typeof markerKinds]:"•";
      const markerInk=safeInlineColor(bulletStyle.color)??style.color;
      const semanticText=portable ? (
        node.type==="header" ? "\\ResumeAIHeader{"+text+"}" :
        node.type==="section" ? "\\ResumeAI"+(node.kind==="experience"?"ExperienceSection":"Section")+"{"+text+"}" :
        node.type==="role" ? "\\ResumeAIRole{"+title+"}{"+styledDate+"}" :
        node.type==="experience" ? "\\ResumeAIEmployer{"+title+"}{"+styledDate+"}" :
        node.type==="bullet" ? hanging?String.raw`\ResumeAIHangingBullet{${indentLength}}{${markerLength}}{${marker}}{${markerInk.slice(1)}}{${text}}`:"\\ResumeAIBullet{"+text+"}" : text
      ) : (node.type==="bullet"?"\\textbullet{} ":"")+text;
      const before = suppressFirstGap?0:bounded(node.typography?.spaceBefore, 0, 80) ??
        (portable&&node.type==="bullet"?bounded(bulletStyle.gap,0,40):undefined) ?? style.gap * spacing;
      suppressFirstGap=false;
      const tracking = bounded(portable?typography.letterSpacing:node.typography?.letterSpacing, -2, 6) ??
        (portable&&!design.layout?(node.type==="header"?-.035*size:node.type==="section"?-.02*size:undefined):undefined);
      // Every emitted row has its own scoped font selection and TeX group.
      // Explicit zero suppresses the template tracking default without invoking
      // fontspec LetterSpace=0, which would unnecessarily alter shaping.
      const trackingCommand = tracking === undefined || tracking === 0 ? "" :
        String.raw`\addfontfeatures{LetterSpace=${Number((100 * tracking / size).toFixed(4))}}`;
      // Project CSS line boxes only in the layout-free single-column base or
      // ordinary leading identity of the simple single-column layout family,
      // when every actually used pinned face shares the same hhea metrics.
      // Unverified/mixed/synthetic faces and body/complex template geometry
      // keep normal native TeX flow.
      const getFace=(spec:string,bold=false,italic=false)=>{
        const key=bold&&italic?"BoldItalicFont":bold?"BoldFont":italic?"ItalicFont":"";
        const match=key?new RegExp("(?:\\[|,)"+key+"=\\{([a-z0-9-]+\\.ttf)\\}","u").exec(spec):
          /\{([a-z0-9-]+\.ttf)\}$/u.exec(spec);
        return match?bundledFonts?.files.find(([path])=>path==="fonts/"+match[1])?.[1]:undefined;
      };
      const spec=portable&&bundledFonts?.families.some(f=>f.family===roleFont)?
        portableFontCommand("fontspec",roleFont,bundledFonts,weight,Boolean(installedFontHashes)):"";
      const bytes=getFace(spec),baseMetrics=portableFaceMetrics(bytes);
      const compatible=(face:Uint8Array|undefined)=>{
        const m=portableFaceMetrics(face);
        return !!m&&!!baseMetrics&&Math.abs(m.ascent-baseMetrics.ascent)<1e-7&&Math.abs(m.descent-baseMetrics.descent)<1e-7;
      };
      const usedRuns=parts?parts.title:richTextForNode(node);
      // A separate right detail may have an independently verified italic
      // face without changing the paragraph's physical line box. Prove its
      // actual packaged face and same physical size, not the style token's
      // spelling. Mixed sizes, unrelated families and fallback faces retain
      // natural TeX flow; neither glyph extents nor line height are clipped.
      const detailSpec=trailing&&detailFont===roleFont&&spec?
        portableFontCommand("fontspec",detailFont,bundledFonts,detailWeight,Boolean(installedFontHashes)):"";
      const detailFace=getFace(detailSpec,false,!!(detailToken.italic??typography.italic));
      const detailMetricsCompatible=!trailing||
        (detailFont===roleFont&&(detailToken.size===undefined||detailToken.size===size)&&compatible(detailFace));
      const rowFacesCompatible=detailMetricsCompatible&&!!baseMetrics&&usedRuns.every(run=>(run.sizePt===undefined||run.sizePt===size)&&compatible(getFace(spec,!!run.bold,!!(typography.italic||run.italic))));
      // The measured pinned editor families reproduce the browser's
      // canonical 96-dpi font box. Other faces retain native metrics.
      const exactEditorFamily=(family:string)=>["Inter","Noto Sans","Raleway"].includes(family)||Object.hasOwn(historicalPortableFamilies,family);
      const editorMetrics=exactEditorFamily(roleFont);
      const lineBox=editorMetrics?portableEditorLineBox:portableLineBox;
      if(inTemplateLead&&!["header","subtitle","contact"].includes(node.type))inTemplateLead=false;
      const ordinaryTemplateIdentity=inTemplateLead&&editorMetrics&&align==="left"&&!date&&!trailing;
      let box=portable&&(!design.layout||ordinaryTemplateIdentity)&&rowFacesCompatible?lineBox(bytes,size,size*leading):undefined;
      if(box&&date){
        const dateFamily=dateFont||roleFont;
        const dateSpec=portableFontCommand("fontspec",dateFamily,bundledFonts,400,Boolean(installedFontHashes));
        const dateBytes=getFace(dateSpec,false,dateType.italic);
        const db=lineBox(dateBytes,dateType.size,dateType.size*1.4);
        if(dateFamily!==roleFont||!db||!compatible(dateBytes)||
          (!editorMetrics&&(db.height>box.height||db.depth>box.depth))||
          !parts?.dates.every(run=>(run.sizePt===undefined||run.sizePt===dateType.size)&&compatible(getFace(dateSpec,!!run.bold,!!(dateType.italic||run.italic)))))box=undefined;
        // Editor flex baseline alignment uses the union of quantized boxes.
        // A divider must not change the next known row's line semantics.
        else if(editorMetrics)box={height:Math.max(box.height,db.height),depth:Math.max(box.depth,db.depth)};
      }
      // The verified inline heading is allowed to enlarge the actual native
      // paragraph line box. This does not disqualify an independently
      // reviewed whole-word preference if its actual selected static faces
      // are also pinned and compatible with editable native shaping.
      const inlineSpec=nativeInlineFace&&bundledFonts?.families.some(f=>f.family===nativeInlineFace!.font)?
        portableFontCommand("fontspec",nativeInlineFace.font,bundledFonts,nativeInlineFace.weight,Boolean(installedFontHashes)):"";
      const verifiedInlineWholeWords=!!nativeInlineFace&&rowFacesCompatible&&exactEditorFamily(nativeInlineFace.font)&&
        !!inlineSpec&&nativeInlineFace.runs.every(run=>!!portableFaceMetrics(getFace(inlineSpec,!!run.bold,!!(nativeInlineFace!.italic||run.italic))));
      // Keep the independently verified first body line's ordinary editor
      // box even when a distinct pinned inline heading ends the paragraph.
      // It has zero width and no terminal counterpart: the larger terminal
      // glyphs and their natural line break/depth remain native.
      const firstInlineBox=inline&&insideReviewedFlow&&node.type==="paragraph"&&node.typography?.align==="justify"&&align==="justify"&&
        editorMetrics&&verifiedInlineWholeWords&&box&&!date&&!trailing?box:undefined;
      if(inline)box=undefined; // Native mixed heading size may enlarge the natural terminal line box.
      const edge=box?boxRule(box):"",firstEdge=firstInlineBox?boxRule(firstInlineBox):edge;
      // For non-justified editor rows, use natural inter-word advance,
      // without squeezing or stretching words to force a break.
      const naturalSpaces=portable&&align!=="justify"?String.raw`\setlength{\spaceskip}{\fontdimen2\font}`:"";
      // A reviewed explicitly justified row uses the browser's preference for
      // ordinary word boundaries. Native TeX still tries its normal language
      // hyphenation if those boundaries cannot fit at its usual tolerance.
      const preferWholeWords=portable&&insideReviewedFlow&&node.typography?.align==="justify"&&align==="justify"&&editorMetrics&&(box||verifiedInlineWholeWords)?
        String.raw`\ResumeAIPreferWholeWords`:"";
      const body=String.raw`${fontCommand("fontspec",roleFont,weight)}\fontsize{${(portable?fontSizeLength:length)(size)}}{${length(size * leading)}}\selectfont
${alignment}${trackingCommand}${bold&&!(portable&&bundledFonts?.families.some(family=>family.family===roleFont)) ? "\\bfseries" : ""}${portable&&typography.italic?"\\itshape":""}${naturalSpaces}${preferWholeWords}\color[HTML]{${color.slice(1)}}
${firstEdge}${semanticText}${inlineText}${edge}`;
      if(nativeDisplayRows&&root&&box&&editorMetrics&&!inline&&!date&&!trailing)
        nativeDisplayRows.set(node.id,{at:rows.length,box,before,body,left:align==="left"});
      rows.push(String.raw`\vspace{${length(before)}}${box||firstInlineBox?"\n\\nointerlineskip":""}
{${body}\par}`);
      // An authored local normal-flow divider is separate from the
      // automatic contact rule. Keep it attached to its preceding paragraph;
      // the rule occupies its own physical height and does not shrink text.
      const divider=inline?.dividerAfter??node.dividerAfter;
      if(divider&&["paragraph","section","header","subtitle"].includes(node.type)&&!node.dates?.trim()&&!node.trailingDetail&&
        /^#[0-9a-f]{6}$/iu.test(divider.color)&&Number.isFinite(divider.widthPt)&&divider.widthPt>=.25&&divider.widthPt<=3&&
        Number.isFinite(divider.gapPt)&&divider.gapPt>=0&&divider.gapPt<=24){
        rows.push(String.raw`\nopagebreak[4]
\vspace{${length(divider.gapPt)}}{\color[HTML]{${divider.color.slice(1)}}\hrule height ${length(divider.widthPt)}}`);
      }
      // Only the layout-free Preview has a ruled contact row. A declared
      // template uses its own unsupported decoration and must not be guessed.
      if(portable&&node.type==="contact"&&!design.layout&&!suppressDefaultContactRule)
        rows.push(String.raw`\vspace{${length(size*.95)}}{\color[HTML]{445450}\hrule${box?" height 0.75bp":""}}`);
    }
    const shares=node.type==="section"||node.type==="header";
    for (const child of node.children ?? []) visit(child, portable&&!shares?inherited:style, false,
      portable&&!shares?inheritedTypography:typography,list,counter);
  }
  if(segments){
    insideReviewedFlow=true;
    function region(nodes:readonly ResumeNode[],keepInitialGap=false,allowInline=true,display?:NativeDisplayToken,third?:ThirdLeadBaseline){
      const start=rows.length;keepPrevious=false;suppressFirstGap=!keepInitialGap;beginInlineRegion(nodes,allowInline);
      nativeDisplayRows=(display||third)&&!keepInitialGap?new Map():undefined;
      let firstDisplayProjected=false;
      for(const node of nodes)visit(node,design,true);
      if(display&&nativeDisplayRows){
        const a=nativeDisplayRows.get(display.firstId),b=nativeDisplayRows.get(display.nextId);
        // Domain applicability already checks exact root membership, full node
        // fingerprints and effective paper geometry. Native independently
        // requires known pinned metrics for both actual emitted rows.
        if(a&&b&&a.before===0&&a.at===start&&b.at>a.at&&
          nodes[0]?.id===display.firstId&&nodes[1]?.id===display.nextId){
          const projected=nativeFirstDisplayBox(display,a.box,b.box,b.before);
          if(projected){
            const normal=boxRule(a.box),old=rows[a.at];
            if(old.split(normal).length===3){rows[a.at]=old.replaceAll(normal,boxRule(projected));firstDisplayProjected=true;}
          }
        }
      }
      // Keep the existing first-display proof independent. Only a successfully
      // projected prior display baseline permits the native third-row relative
      // pitch refinement in this first full-width lead. Preserve all text and
      // link runs in the two literal writer bodies. Runtime TeX measures the
      // actual loaded glyph boxes before allowing a positive ordinary gap.
      if(third&&display&&firstDisplayProjected&&nativeDisplayRows&&third.previousId===display.nextId&&
          Math.abs(third.sourcePreviousBaselinePt-display.sourceNextBaselinePt)<=.25){
        const a=nativeDisplayRows.get(third.previousId),b=nativeDisplayRows.get(third.nextId);
        if(a&&b&&a.left&&b.left&&b.at===a.at+1&&nodes[1]?.id===third.previousId&&nodes[2]?.id===third.nextId&&
           Math.abs(b.before-third.ordinaryGapPt)<=.0001){
          const pitch=Number((third.sourceNextBaselinePt-third.sourcePreviousBaselinePt).toFixed(6))+"bp";
          const normal=length(b.before),before=length(a.before);
          if(validPortableLeadBaselineGap(pitch,normal,before))
            rows.splice(a.at,2,String.raw`\ResumeAILeadGapPair{${pitch}}{${normal}}{${before}}{${a.body}}{${b.body}}`);
        }
      }
      nativeDisplayRows=undefined;
      return rows.splice(start).join("\n");
    }
    let currentTop=top;
    const physical=(value:number)=>Number(value.toFixed(6))+"mm";
    for(const segment of segments){
      const nextTop=segment.topInsetMm??top;
      if(nextTop!==currentTop){
        // newgeometry itself starts a fresh page and updates text height.
        // Do not emit a redundant explicit break, and restore the ordinary
        // top edge for the next segment that does not override it.
        rows.push(String.raw`\ResumeAIFlowTop{${physical(nextTop)}}{${physical(right)}}{${physical(bottom)}}{${physical(left)}}`);
        currentTop=nextTop;
      }else if(segment.newPage&&rows.length)rows.push(String.raw`\newpage`);
      if(segment.mode==="single"){rows.push(region(segment.main));continue;}
      if(segment.readingOrder==="right-first"){
        rows.push("% Reviewed right-first region: canonical editable single-flow fallback.",region(segment.reading,false,false));
        continue;
      }
      const display=(segment as typeof segment&{firstDisplayBox?:NativeDisplayToken}).firstDisplayBox;
      const lead=region(segment.lead,false,true,display,segment.thirdLeadBaseline),leftRows=region(segment.left,!!lead.trim()),rightRows=region(segment.right,!!lead.trim());
      // The content is present once in the source. The fixed command measures
      // its natural normal-flow minipages and emits canonical flow on overflow.
      // The reviewed physical trailing inset applies only to the columns.
      const inset=(segment as typeof segment&{rightEndInsetPt?:number}).rightEndInsetPt??0;
      const insetSuffix=inset>0?"{"+length(inset)+"}":"";
      const macroSuffix=inset>0?"Inset":"";
      if(segment.leftPanel){
        const pad=segment.leftPanel.paddingPt.map(n=>"{"+length(Math.floor(n*1000+1e-7)/1000)+"}").join("");
        const start=segment.leftPanel.startPt??0;
        rows.push(start>0?
          String.raw`\ResumeAIFlowOffsetPanelPage${macroSuffix}{${Number(segment.leftFraction.toFixed(6))}}{${length(segment.gutterPt)}}{${segment.leftPanel.color.slice(1)}}{${pad}}{${length(start)}}{${lead}}{${leftRows}}{${rightRows}}${insetSuffix}`:
          String.raw`\ResumeAIFlowPanelPage${macroSuffix}{${Number(segment.leftFraction.toFixed(6))}}{${length(segment.gutterPt)}}{${segment.leftPanel.color.slice(1)}}{${pad}}{${lead}}{${leftRows}}{${rightRows}}${insetSuffix}`);
      }else rows.push(String.raw`\ResumeAIFlowPage${macroSuffix}{${Number(segment.leftFraction.toFixed(6))}}{${length(segment.gutterPt)}}{${lead}}{${leftRows}}{${rightRows}}${insetSuffix}`);
    }
  }else{
    if(draft.design.flowPlan)rows.push("% Reviewed layout unavailable in this output; canonical editable single flow.");
    beginInlineRegion(draft.children,portable&&!draft.design.flowPlan&&!design.layout);
    for (const node of draft.children) visit(node, design, true);
  }
  const marginOptions = top === right && top === bottom && top === left
    ? "margin=" + top + "mm"
    : "top=" + top + "mm,right=" + right + "mm,bottom=" + bottom + "mm,left=" + left + "mm";
  return String.raw`${marker}${JSON.stringify(design)}
% Compile with LuaLaTeX. ${installedFontHashes ? "Requires exact pinned static TTF files in the TeX font search path. Verify each SHA-256 before compilation." : portable ? (bundledFonts?.families.length ? "Bundled pinned fonts and Latin Modern fallback." : "This archive uses the standard Latin Modern fallback.") : `Install these Google Fonts locally first: ${[...fonts].join(", ")}.`}
${installedFontHashes ? installedFontHashes.map(value=>"% Required font: "+value).join("\n")+"\n" : ""}% The import profile reads only the first line. TeX pagination can differ from the web preview.
\documentclass{article}
\usepackage[${design.paper === "A4" ? "a4paper" : "letterpaper"},${marginOptions}]{geometry}
\usepackage{fontspec,xcolor}
${hasPortrait ? String.raw`\usepackage{graphicx}` + "\n" : ""}\usepackage[normalem]{ulem}
${portable?String.raw`\definecolor{ResumeAILink}{HTML}{${design.color.slice(1)}}
\usepackage[colorlinks=true,urlcolor=ResumeAILink${design.typography?.underlineLinks===false?",pdfborder={0 0 0}":""}]{hyperref}`:String.raw`\usepackage[hidelinks]{hyperref}`}
${portable ? portableCommands+"\n" : ""}${rows.some(row=>row.includes("\\ResumeAILeadGapPair{"))?portableLeadBaselineGapCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIPreferWholeWords"))?portableWholeWordFlowCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIInlineHeading{"))?portableInlineHeadingCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIHangingBullet{"))?portableHangingMarkerCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIPlainTrailingDetail{"))?portablePlainDetailCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIStyledTrailingDetail{"))?portableStyledDetailCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIRunSize{"))?portableInlineSizeCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIRunSpace{"))?portableInlineSpaceCommand+"\n":""}${nativeColumns?portableFlowCommands+"\n":""}${nativePanels?portablePanelCommands+"\n":""}${nativePanelOffsets?portableOffsetPanelCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIFlowPageInset{"))?portableFlowInsetCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIFlowPanelPageInset{"))?portablePanelInsetCommand+"\n":""}${rows.some(row=>row.includes("\\ResumeAIFlowOffsetPanelPageInset{"))?portableOffsetPanelInsetCommand+"\n":""}${nativeTop?portableTopInsetCommand+"\n":""}${fontCommand("setmainfont",design.font)}${fontAliases.size?"\n"+[...fontAliases].map(([spec,name])=>spec.replace(/^\\fontspec/,"\\newfontfamily\\"+name)).join("\n"):""}
\pagestyle{empty}
\setlength{\parindent}{0pt}
\setlength{\parskip}{0pt}
\begin{document}
${hasPortrait ? String.raw`\noindent\hfill\includegraphics[width=22mm,height=26mm,keepaspectratio]{${portablePortraitPath}}\par` + "\n" : ""}${rows.join("\n")}
\end{document}
`;
}

/** Deterministic ZIP32 using stored entries; all paths are fixed ASCII literals. */
function storedZip(entries: ReadonlyArray<readonly [string, string | Uint8Array]>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  const table = Array.from({ length: 256 }, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n;
  });
  let offset = 0;
  let directorySize = 0;
  for (const [path, content] of entries) {
    const name = encoder.encode(path);
    const body = typeof content === "string" ? encoder.encode(content) : content;
    let crc = 0xffffffff;
    for (const byte of body) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
    crc ^= 0xffffffff;
    const local = new Uint8Array(30 + name.length);
    const header = new DataView(local.buffer);
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(12, 33, true); // 1980-01-01
    header.setUint32(14, crc, true);
    header.setUint32(18, body.length, true);
    header.setUint32(22, body.length, true);
    header.setUint16(26, name.length, true);
    local.set(name, 30);
    chunks.push(local, body);
    const central = new Uint8Array(46 + name.length);
    const record = new DataView(central.buffer);
    record.setUint32(0, 0x02014b50, true);
    record.setUint16(4, 20, true);
    record.setUint16(6, 20, true);
    record.setUint16(14, 33, true);
    record.setUint32(16, crc, true);
    record.setUint32(20, body.length, true);
    record.setUint32(24, body.length, true);
    record.setUint16(28, name.length, true);
    record.setUint32(42, offset, true);
    central.set(name, 46);
    directory.push(central);
    offset += local.length + body.length;
    directorySize += central.length;
  }
  const end = new Uint8Array(22);
  const trailer = new DataView(end.buffer);
  trailer.setUint32(0, 0x06054b50, true);
  trailer.setUint16(8, entries.length, true);
  trailer.setUint16(10, entries.length, true);
  trailer.setUint32(12, directorySize, true);
  trailer.setUint32(16, offset, true);
  const archive = new Uint8Array(offset + directorySize + end.length);
  let cursor = 0;
  for (const bytes of [...chunks, ...directory, end]) {
    archive.set(bytes, cursor);
    cursor += bytes.length;
  }
  return archive;
}

export function latexZip(draft: Pick<ResumeDraft, "children" | "design" | "photo">, bundledFonts?:PortableFonts,options:{useReviewedMarkedSpacing?:boolean;onWarning?:(warning:string)=>void}={}): Uint8Array<ArrayBuffer> {
  const design = documentProfile(draft.design);
  const portrait = draft.photo && design.layout && layouts[design.layout].photo ? portableJpeg(draft.photo) : undefined;
  const requested = portableReferencedFamilies(draft);
  const families = bundledFonts?.families.filter(f=>requested.includes(f.family)) ?? [];
  const referencePaths=new Set(families.flatMap(f=>[
    ...[f.regular,f.bold,f.italic,f.boldItalic,...(f.weights??[]).flatMap(w=>[w.regular,w.italic])].filter(Boolean).map(path=>"fonts/"+path),
    portableLicensePath(f.family),
  ]));
  const files=(bundledFonts?.files??[]).filter(([path])=>referencePaths.has(path));
  if(new Set(files.map(([path])=>path)).size!==referencePaths.size || files.length!==referencePaths.size)throw Error("Incomplete or duplicate portable font assets");
  const included={families,files};
  const marked=options.useReviewedMarkedSpacing===true?projectReviewedLatexMarkedSpacing(draft,included):{draft,applied:0};
  const markedWarning=options.useReviewedMarkedSpacing===true&&!marked.applied?unavailableMarkedLatex:undefined;
  if(markedWarning)options.onWarning?.(markedWarning);
  const manifest = {
    version: 1,
    requested,
    resolved: families.length ? [...families.map(f=>f.family), "Latin Modern Roman (fallback)"] : "Latin Modern Roman",
    mappings: requested.map(family=>{
      const selected=families.find(f=>f.family===family);
      return {family,resolved:selected?family:"Latin Modern Roman",...(selected?{weights:[400,700,...(selected.weights??[]).map(w=>w.weight)].sort((a,b)=>a-b)}:{}),
        ...(selected&&!selected.italic?{italic:"Synthetic slant (the pinned family has no italic face)"}:{})};
    }),
    bundledAssets: files.map(([path])=>path),
    substitution: families.length ? "Only pinned SIL OFL families are bundled. Other faces use Latin Modern." : "No custom font assets are redistributed. LuaLaTeX uses Latin Modern from the local TeX distribution.",
  };
  return storedZip([
    ["main.tex", renderLatex(marked.draft, true, Boolean(portrait),included)],
    ...files,
    ...(portrait ? [[portablePortraitPath, portrait] as const] : []),
    ["fonts.json", JSON.stringify(manifest, null, 2) + "\n"],
    ["README.txt", [
      "Resume AI — editable LaTeX project",
      "Extract to an empty directory. Run offline: lualatex --no-shell-escape main.tex",
      "Install LuaLaTeX, Latin Modern, fontspec, geometry, xcolor, ulem, and hyperref with your TeX distribution before going offline.",
      "Build only source you trust. The Resume AI import profile does not execute TeX.",
      families.length ? "See fonts.json and fonts/ for bundled pinned fonts, licenses and fallback families." : "See fonts.json for font substitutions. This ZIP does not bundle font files.",
      ...(portrait ? ["The selected portrait is included as assets/portrait.jpg (graphicx; JPEG metadata was removed). Its placement may differ from the web layout."] : []),
      "Editor pagination, unsupported glyphs and rich typography can differ from this editable project.",
      ...(marked.applied?["Your separate reviewed source spacing selection uses the exact bundled font and existing positive editable TeX glue. No line break is forced; edits can naturally reflow."]:markedWarning?[markedWarning]:[]),
      ...(families.length?["Matching pinned face metrics project base single-column line boxes. Mixed faces, synthetic styles, templates and fallback fonts keep native TeX flow."]:[]),
      "Custom list markers, per-block weight, text decoration, emphasis fonts, tabs and non-portrait assets are not fully reproduced.",
      ...(draft.design.flowPlan?["Reviewed left-first columns are naturally measured during compilation; overflow or unsupported right-first order falls back to canonical single flow. Re-import requires layout review."]:["Template multi-column decoration is not reproduced."]),
      "Families without a licensed italic face use a synthetic slant; see the font mappings in fonts.json.",
      "",
    ].join("\n")],
  ]);
}
