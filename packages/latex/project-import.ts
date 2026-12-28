import {proveLiteralLinkedBullet} from "./literal-linked-bullet.ts";
import {proveLiteralSentenceSpaces} from "./literal-sentence-space.ts";
import {proveLiteralMarkedRagged} from "./literal-marked-ragged.ts";
import { proveTexSourceFlow, type TexFlowEvent, type TexLiteralInputSite } from "./static-flow.ts";
import type { ResumeNode, ResumeNodeType, RichTextRun, PaperSize } from "../domain/types.ts";
import {portableHangingMarkerCommand,validPortableHangingMarker} from "./hanging-marker.ts";
import {portableWholeWordFlowCommand} from "./whole-word-flow.ts";
import {portableLeadBaselineGapCommand,validPortableLeadBaselineGap} from "./lead-baseline-gap.ts";
import {historicalZipFontProof} from "./historical-import-proof.ts";
import {portablePlainDetailCommand,portableStyledDetailCommand} from "./trailing-detail.ts";
import {trailingDetailMax} from "../domain/trailing-detail.ts";
import {portableInlineSpaceCommand,portableInlineSpaceValue} from "./inline-space.ts";
import {portableInlineSizeCommand,portableInlineSizeValue} from "./inline-size.ts";
import {portableInlineHeadingCommand} from "./inline-heading.ts";
import {portableFlowCommands,validPortableFlowDimensions,portablePanelCommands,validPortablePanelDimensions,portableOffsetPanelCommand,validPortablePanelStart,portableTopInsetCommand,validPortableTopInsets,portableFlowInsetCommand,portablePanelInsetCommand,portableOffsetPanelInsetCommand,validPortableRightEndInset} from "./portable-flow.ts";

import { defaultFontName, pdfSupportedFamily } from "../fonts/catalog.ts";
import { safeHref, hasLinkedInlineSpaceContext } from "../domain/rich-text.ts";
import { literalSourceFont, literalSourceSize, staticTexTypography, type StaticTexTypography, type TexSourceRowTypography } from "./static-typography.ts";

export interface TexProjectIssue {
  kind: "missing-content" | "missing-asset" | "unsupported";
  file: string;
  line: number;
  message: string;
  /** Resolved or proposed archive-relative path, never an external location. */
  path?: string;
  fontMatch?: string;
  proposedFallback?: string;
}

const decoder = new TextDecoder("utf-8", { fatal: true });
const LIMIT = 24 * 1024 * 1024;
const FILES = 128;
const DEPTH = 24;

function safePath(path: string) {
  if (!path || path.length > 300 || /[\\:\x00-\x1f\x7f]/.test(path) ||
      path.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("Unsafe TeX project path");
  }
  return path;
}

export function texPathKey(path: string) {
  return safePath(path).normalize("NFC").toLowerCase();
}

// Preserve character offsets and newlines for diagnostics. A percent is
// escaped only if an odd number of preceding backslashes escapes it.
function uncomment(text: string) {
  return text.replace(/(?:^|[^\\])(\\\\)*%[^\r\n]*/g,
    (match) => match.slice(0, match.indexOf("%")) + " ".repeat(match.length - match.indexOf("%")));
}

type Span = { start: number; end: number; next: number };
function group(text: string, start: number, end: number, open = "{", close = "}"): Span | undefined {
  while (start < end && /\s/.test(text[start])) start++;
  if (text[start] !== open) return;
  const stack = [close];
  for (let i = start + 1; i < end; i++) {
    if (text[i] === "\\") { i++; continue; }
    if (text[i] === stack.at(-1)) {
      stack.pop();
      if (!stack.length) return { start: start + 1, end: i, next: i + 1 };
    } else if (text[i] === "{") stack.push("}");
    else if (open === "[" && text[i] === "[") stack.push("]");
    if (stack.length > DEPTH) throw Error("TeX group nesting exceeds limit");
  }
  throw Error("Unclosed TeX group");
}
function commandAt(text: string, start: number, end: number) {
  const name = /^[a-zA-Z]+\*?|^[^a-zA-Z]/.exec(text.slice(start + 1, Math.min(end, start + 258)))?.[0];
  if (!name) throw Error("Incomplete TeX command");
  return { name, next: start + 1 + name.length };
}

const textMarks: Record<string, keyof Omit<RichTextRun, "text" | "href" | "color" | "sizePt" | "spacePt">> = {
  textbf:"bold", textit:"italic", emph:"italic", underline:"underline", uline:"underline", sout:"strike",
};
const symbols: Record<string, string> = {
  textbackslash:"\\", textasciicircum:"^", textasciitilde:"~", textemdash:"—", textendash:"–", textbar:"|",
  "%":"%", "$":"$", "#":"#", "&":"&", "_":"_", "{":"{", "}":"}", " ":" ",
};
const layoutArguments: Record<string, number> = {
  vspace:1, hspace:1, fontsize:2, fontseries:1, fontshape:1, color:1, textcolor:1,
  addfontfeatures:1, setlength:2, addtolength:2, pagestyle:1, thispagestyle:1,
};
const layoutWords = new Set(["selectfont","raggedright","raggedleft","centering","noindent","indent",
  "small","footnotesize","normalsize","large","Large","LARGE","huge","Huge","smallskip","medskip","bigskip"]);
const environments = new Set(["itemize","enumerate","description","center","flushleft","flushright"]);
// Fixed, versioned writer signatures. We recognise their semantic data
// only when the exact declarations are present; no user macro is evaluated.
const knownDialect = {
  ResumeAISection: {type:"section",decl:String.raw`\newcommand{\ResumeAISection}[1]{#1}`},
  ResumeAIExperienceSection: {type:"section",decl:String.raw`\newcommand{\ResumeAIExperienceSection}[1]{#1}`},
  ResumeAIHeader: {type:"header",decl:String.raw`\newcommand{\ResumeAIHeader}[1]{#1}`},
  ResumeAIRole: {type:"role",decl:String.raw`\newcommand{\ResumeAIRole}[2]{#1\hfill {#2}}`},
  ResumeAIEmployer: {type:"experience",decl:String.raw`\newcommand{\ResumeAIEmployer}[2]{#1\hfill {#2}}`},
  ResumeAIBullet: {type:"bullet",decl:String.raw`\newcommand{\ResumeAIBullet}[1]{\textbullet{} #1}`},
} as const;
// TeX's conventional text-mode dash ligatures. Exact runs only; never
// join across token/group boundaries or mutate explicit URL-like text.
function proseDashes(text:string){
  return text.split(/((?:https?:\/\/|mailto:|tel:)[^\s]+)/i).map((part,i)=>i%2?part:
    part.replace(/(?<!-)---(?!-)|(?<!-)--(?!-)/g,run=>run.length===3?"—":"–")).join("");
}
// Merely classify a declared macro as forwarding text in ordinary font mode.
// Never execute its definition. External/unknown or ambiguous definitions keep
// literal punctuation and their existing unsupported-source finding.
const proseWrapperCommands=new Set(["textbf","textit","emph","underline","uline","sout","bfseries","itshape",
  "em","normalfont","mdseries","upshape","hfill","quad","qquad","par","item"]);
function plainTextWrapper(body:string){
  return !/\$|[~^]/.test(body)&&[...body.matchAll(/\\([a-zA-Z]+\*?|[^a-zA-Z])/g)]
    .every(match=>proseWrapperCommands.has(match[1]));
}
const knownPackages = new Set(["fontspec","hyperref","xcolor","graphicx","geometry","enumitem","parskip",
  "titlesec","array","fancyhdr","ulem","url","fontenc","inputenc","babel","lmodern"]);

export function parseTexProject(files: ReadonlyMap<string, Uint8Array>, requested?: string) {
  if (!files.size || files.size > FILES) throw new Error("Invalid TeX project file count");
  let size = 0;
  const sources = new Map<string, string>();
  const paths = new Set<string>();
  for (const [filename, bytes] of files) {
    const key = texPathKey(filename);
    if (paths.has(key)) throw Error("Duplicate TeX project path");
    paths.add(key);
    size += bytes.byteLength;
    if (size > LIMIT) throw new Error("TeX project exceeds size limit");
    if (/\.(?:tex|cls|sty)$/i.test(filename)) {
      if (bytes.byteLength > 512 * 1024) throw new Error("TeX source exceeds size limit");
      sources.set(filename, uncomment(decoder.decode(bytes)));
    }
  }
  for (const path of paths) {
    const components=path.split("/");
    for(let i=1;i<components.length;i++)if(paths.has(components.slice(0,i).join("/")))throw Error("Conflicting TeX project paths");
  }
  const entries = [...sources].filter(([path, text]) => /\.tex$/i.test(path) && /\\begin\s*\{document\}/.test(text)).map(([path]) => path).sort();
  if (requested && !entries.includes(requested)) throw new Error("Invalid TeX document entry");
  const entry = requested ?? (entries.length === 1 ? entries[0] : undefined);
  const historicalFontMatch=historicalZipFontProof(files);
  const nodes: ResumeNode[] = [];
  const issues: TexProjectIssue[] = [];
  const paperHints = new Set<PaperSize>();
  let paperAmbiguous=false, supportedClassCount=0;
  function paperOptions(options:string|undefined){
    for(const raw of options?.split(",")??[]){
      const token=raw.trim();
      if(/^(?:paper\s*=\s*)?letterpaper$/.test(token))paperHints.add("Letter");
      else if(/^(?:paper\s*=\s*)?a4paper$/.test(token))paperHints.add("A4");
      else if(/paper|landscape|layout|orientation/i.test(token))paperAmbiguous=true;
    }
  }
  if (!entry) return { entries, nodes, issues, declaredPaper:undefined, paperWarning:undefined, sourceTypography:undefined, sourceDesign:undefined, sourceFlow:undefined };
  const active = new Set<string>();
  const declaredProseMacros=new Map<string,boolean>();
  const declaredFontSwitches=new Set<string>();
  const declaredMacroNames=new Set<string>();
  const dynamicallyDefinedMacros=new Set([...sources.values()].flatMap(source=>
    [...source.matchAll(/\\(?:def|gdef|edef|xdef|let|futurelet)\s*\\([a-zA-Z]+)/g)].map(match=>match[1])));
  // Explicit font mapping changes disqualify conventional ligature inference.
  // Scope is intentionally conservative across the bounded local project.
  const literalQuadSafe=![...sources.values()].some(source=>/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|edef|xdef|let|futurelet)\s*\{?\s*\\(?:quad|qquad)\b/u.test(source)||/\\(?:csname|catcode|directlua|scantokens|expandafter|fontdimen|fontspec|addfontfeatures|defaultfontfeatures)\b/u.test(source));
  const conventionalDashes=![...sources.values()].some(source=>/Ligatures\s*=\s*(?:\{[^}]*NoTeX|NoTeX|ResetAll)|Mapping\s*=|RawFeature\s*=|\\(?:DisableLigatures|noligatures)\b/i.test(source));
  type DialectName = keyof typeof knownDialect;
  const dialect = new Set<DialectName>();
  const rootSource=sources.get(entry)!;
  const preamble=rootSource.slice(0,/\\begin\s*\{document\}/.exec(rootSource)!.index);
  const preambleLines=preamble.split(/\r?\n/).map(line=>line.trim());
  const portableFlow= preamble.includes(portableFlowCommands)&&
    [...sources.values()].join("\n").match(/\\(?:newcommand|renewcommand|providecommand|def|let|edef)\s*\{?\\ResumeAIFlowPage\b/g)?.length===1;
  const allFlowSources=[...sources.values()].join("\n");
  const portableTop=preamble.includes(portableTopInsetCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|def|let|edef)\s*\{?\\ResumeAIFlowTop\b/g)?.length===1;
  const portableInlineSpace=preambleLines.includes(portableInlineSpaceCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|let|edef|xdef|futurelet)\s*\{?\\ResumeAIRunSpace\b/g)?.length===1&&
    !dynamicallyDefinedMacros.has("ResumeAIRunSpace");
  const portableInlineSize=preambleLines.includes(portableInlineSizeCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|let|edef|xdef|futurelet)\s*\{?\\ResumeAIRunSize\b/g)?.length===1&&
    !dynamicallyDefinedMacros.has("ResumeAIRunSize");
  const recognizedInlineHeading=preambleLines.includes(portableInlineHeadingCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|let|edef|xdef|futurelet)\s*\{?\\ResumeAIInlineHeading\b/g)?.length===1&&
    !dynamicallyDefinedMacros.has("ResumeAIInlineHeading");
  const recognizedLeadBaselineGap=preamble.includes(uncomment(portableLeadBaselineGapCommand))&&decoder.decode(files.get(entry)!).includes(portableLeadBaselineGapCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|let|edef|xdef|futurelet)\s*\{?\\ResumeAILeadGapPair\b/g)?.length===1&&
    !/\\(?:ResumeAILeadPriorBox|ResumeAILeadNextBox|ResumeAILeadGap|ifResumeAILeadGapValid|ResumeAILeadGapValidtrue|ResumeAILeadGapValidfalse)\b/u.test(allFlowSources.replace(uncomment(portableLeadBaselineGapCommand),""));
  const recognizedWholeWordFlow=preambleLines.includes(portableWholeWordFlowCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|let|edef|xdef|futurelet)\s*\{?\\ResumeAIPreferWholeWords\b/g)?.length===1&&
    !dynamicallyDefinedMacros.has("ResumeAIPreferWholeWords");
  const recognizedHangingMarker=preamble.includes(uncomment(portableHangingMarkerCommand))&&decoder.decode(files.get(entry)!).includes(portableHangingMarkerCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|let|edef|xdef|futurelet)\s*\{?\\ResumeAIHangingBullet\b/g)?.length===1;
  const recognizedPlainDetail=preambleLines.includes(portablePlainDetailCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|let|edef|xdef|futurelet)\s*\{?\\ResumeAIPlainTrailingDetail\b/g)?.length===1;
  const recognizedStyledDetail=preambleLines.includes(portableStyledDetailCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|let|edef|xdef|futurelet)\s*\{?\\ResumeAIStyledTrailingDetail\b/g)?.length===1;
  const portablePanel=portableFlow&&preamble.includes(portablePanelCommands)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|def|let|edef)\s*\{?\\ResumeAIFlowPanelPage\b/g)?.length===1&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|def|let|edef)\s*\{?\\ResumeAIFlowSetPanelPadding\b/g)?.length===1;
  const portableOffsetPanel=portablePanel&&preamble.includes(portableOffsetPanelCommand)&&
    allFlowSources.match(/\\(?:newcommand|renewcommand|providecommand|def|let|edef)\s*\{?\\ResumeAIFlowOffsetPanelPage\b/g)?.length===1;
  const portableInsetMacros=new Set<string>();
  for(const [name,definition,allowed] of [
    ["ResumeAIFlowPageInset",portableFlowInsetCommand,portableFlow],
    ["ResumeAIFlowPanelPageInset",portablePanelInsetCommand,portablePanel],
    ["ResumeAIFlowOffsetPanelPageInset",portableOffsetPanelInsetCommand,portableOffsetPanel],
  ] as const){
    const definitions=new RegExp(String.raw`\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|def|gdef|let|edef|xdef|futurelet)\s*\{?\\`+name+String.raw`\b`,"g");
    if(allowed&&preamble.includes(definition)&&allFlowSources.match(definitions)?.length===1&&!dynamicallyDefinedMacros.has(name))
      portableInsetMacros.add(name);
  }

  for(const name of Object.keys(knownDialect) as DialectName[]){
    const declarations=preambleLines.filter(line=>/\\(?:newcommand|renewcommand|providecommand|def|let|edef)\b/.test(line)&&line.includes("\\"+name));
    if(declarations.length===1&&declarations[0]===knownDialect[name].decl)dialect.add(name);
  }
  const reachableDeclarations=new Map<string,string>();
  let staticSource:StaticTexTypography|undefined;
  let standardMinipageZero=false,standardMinipageJustified=false,standardMainRagged=false;
  type RowBoundary={id:string;end:number};
  type ParagraphBoundary=RowBoundary&{kind:"regular"|"section";exitPitchPt?:number;ordinaryBody?:true};
  type LiteralColumnSkip=RowBoundary&{skipPt:number};
  type LiteralInputCarry={paragraph?:ParagraphBoundary;role?:RowBoundary;list?:RowBoundary;columnSkip?:LiteralColumnSkip};
  const sourceTypography:Record<string,TexSourceRowTypography>=Object.create(null);
  type SourceMarks={sourceFont?:string;sourceSize?:number;sourceLeading?:number;sourceColor?:string};
  const runSource=new WeakMap<RichTextRun,SourceMarks>();
  const uniformSource=(runs:readonly RichTextRun[]):TexSourceRowTypography=>{
    const visible=runs.filter(r=>r.text.trim()),observed=visible.map(r=>runSource.get(r));
    if(!visible.length)return {};
    const all=(k:keyof SourceMarks)=>observed[0]?.[k]!==undefined&&observed.every(r=>r?.[k]===observed[0]?.[k])?observed[0]?.[k]:undefined;
    const font=all("sourceFont"),size=all("sourceSize"),lineHeight=all("sourceLeading");
    const colors=visible.map((r,i)=>r.color??observed[i]?.sourceColor),color=colors[0]&&colors.every(c=>c===colors[0])?colors[0]:undefined;
    return {...(typeof font==="string"?{font}:{}),...(typeof size==="number"?{size}:{}),
      ...(typeof lineHeight==="number"?{lineHeight}:{}),...(color?{color}:{}),...(staticSource?.untracked&&typeof font==="string"&&typeof size==="number"?{letterSpacing:0}:{}),
      ...(size!==undefined?{weight:visible.every(r=>r.bold)?700:400}:{}),...(visible.every(r=>r.italic)?{italic:true}:{})};
  };
  let expanded = 0;
  let section: ResumeNode | undefined;
  let expandedNodes = 0;
  const flowEvents:TexFlowEvent[]=[];
  const literalInputSites:TexLiteralInputSite[]=[];
  let tokenCount = 0;
  const emit = (type: ResumeNodeType, richText: RichTextRun[], extra?: Pick<ResumeNode,"kind"|"dates"|"trailingDetail">, proof?:TexSourceRowTypography) => {
    const first = richText.findIndex((run) => run.text.trim() !== "");
    if (first === -1) return;
    const typography={...uniformSource(richText),...proof};
    // Uniform source ink belongs to the independently reviewed row typography.
    // Mixed and linked glyphs keep exact known local run ink; a missing
    // witness is never replaced by an invented body/accent color.
    richText=richText.map(run=>{if(run.spacePt!==undefined)return run;const color=run.color??runSource.get(run)?.sourceColor;return color&&(!typography.color||run.href)?{...run,color}:run;});
    richText = richText.slice(first, richText.findLastIndex((run) => run.text.trim() !== "") + 1);
    richText[0] = { ...richText[0], text: richText[0].text.trimStart() };
    const last = richText.length - 1;
    richText[last] = { ...richText[last], text: richText[last].text.trimEnd() };
    richText=richText.map((run,index)=>{
      if(run.spacePt===undefined||!run.href||hasLinkedInlineSpaceContext(richText,index))return run;
      const {spacePt:_width,href:_target,...ordinary}=run;return ordinary;
    });
    const text = richText.map((run) => run.text).join("");
    if (expandedNodes >= 2000) throw new Error("Too many imported blocks");
    const node: ResumeNode = { id: "tex-" + (expandedNodes++), type, text, richText,...extra };
    if(Object.keys(typography).length)sourceTypography[node.id]=typography;
    if(type==="header"){section=undefined;nodes.push(node);}
    else if (type === "section") { section = node; nodes.push(node); }
    else if (section) (section.children ??= []).push(node);
    else nodes.push(node);
  };
  const dirname = (file: string) => file.includes("/") ? file.slice(0, file.lastIndexOf("/") + 1) : "";
  const entryDir = dirname(entry);
  // Preflight only literal braced source dependencies, using the same
  // relative-to-file/entry lookup as visit. Any unresolved/ambiguous name
  // disables cross-file spacing proof; ordinary staging still reports it.
  const literalInputsComplete=[...sources].every(([file,source])=>{
    const uses=[...source.matchAll(/\\input\s*\{([A-Za-z0-9_./-]+)\}/g)];
    if(uses.length!==(source.match(/\\input(?![A-Za-z])/g)??[]).length)return false;
    return uses.every(m=>{
      const name=m[1].replace(/^(?:\.\/)+/,"");
      if(!name||name.startsWith("/")||name.split("/").some(part=>part===".."||part==="."||!part))return false;
      const matches=[...new Set([dirname(file),entryDir].flatMap(dir=>[dir+name,dir+name+".tex"]).filter(path=>files.has(path)))];
      return matches.length===1&&/\.tex$/i.test(matches[0])&&sources.has(matches[0]);
    });
  });
  const graphicDirs: string[] = [];
  type Marks = Omit<RichTextRun, "text"> & SourceMarks;
  const sourceMarks=():SourceMarks=>{const normal=staticSource?.size("normalsize");return {sourceFont:staticSource?.mainFont,sourceSize:normal?.size,sourceLeading:normal?.lineHeight,sourceColor:staticSource?.ink?.defaultColor};};
  function visit(file: string, bodyOnly: boolean, definitionsOnly = false, firstDisplayInput = false, inheritedMinipage?:boolean, continuousInput=false, incoming?:LiteralInputCarry):LiteralInputCarry|undefined {
    if (active.has(file)) throw new Error("Cyclic TeX inputs");
    if (active.size > 16) throw new Error("TeX input nesting exceeds limit");
    const source = sources.get(file)!;
    const original=decoder.decode(files.get(file)!);
    expanded += source.length;
    if (expanded > LIMIT || issues.length > 2000) throw new Error("TeX expansion exceeds limit");
    active.add(file);
    const start = bodyOnly ? /\\begin\s*\{document\}/.exec(source)! : null;
    const offset = start ? start.index + start[0].length : 0;
    const closing = bodyOnly ? /\\end\s*\{document\}/.exec(source.slice(offset)) : null;
    if (bodyOnly && !closing) throw new Error("TeX document is missing its closing boundary");
    const limit = closing ? offset + closing.index : source.length;
    // Explicit page-register mutations, landscape wrappers, or dynamic
    // declaration constructs make named-paper hints unsafe. Source is never
    // compiled, so the result is advisory, not measured physical geometry.
    const paperSource=bodyOnly&&portableTop?source.replace(portableTopInsetCommand,""):source;
    if(/\\(?:paperwidth|paperheight|pdfpagewidth|pdfpageheight|pagewidth|pageheight|papersize|special|newgeometry|restoregeometry|loadgeometry|PassOptionsToPackage|PassOptionsToClass|pdfvariable|catcode|csname|directlua)\b|\\begin\s*\{landscape\}/.test(paperSource))paperAmbiguous=true;
    if(bodyOnly&&/\\(?:geometry|usepackage|documentclass)\b/.test(source.slice(offset,limit)))paperAmbiguous=true;
    let seenGeometryCommands=0;
    const dir = dirname(file);
    const lineStarts = [0];
    for (let i=0; i<source.length; i++) if(source[i]==="\n") lineStarts.push(i+1);
    function report(index: number, kind: TexProjectIssue["kind"], message: string, path?: string,
      extra?: Pick<TexProjectIssue, "fontMatch" | "proposedFallback">) {
      let lo=0, hi=lineStarts.length;
      while(hi-lo>1){const m=(lo+hi)>>1;if(lineStarts[m]<=index)lo=m;else hi=m}
      issues.push({ kind, file, line:lo+1, message, ...(path ? { path } : {}), ...extra });
      if (issues.length > 2000) throw new Error("Too many TeX import issues");
    }
    const value = (span: Span) => source.slice(span.start, span.end);
    function resolve(name: string, suffixes: readonly string[], extraDirs: readonly string[] = []) {
      name = name.trim();
      while (name.startsWith("./")) name = name.slice(2);
      safePath(name);
      const directories = [...new Set([dir, entryDir, ...extraDirs])];
      const candidates = directories.flatMap(base => suffixes.map(suffix => base + name + suffix));
      // Do not silently choose among ambiguous copies in different paths.
      const matches = [...new Set(candidates.filter(candidate=>files.has(candidate)))];
      if (matches.length > 1) throw Error("Ambiguous TeX project dependency: " + name);
      const suffix = /\.[a-z0-9]+$/i.test(name) ? "" : suffixes.find(s=>s) ?? "";
      const proposedDir = !name.includes("/") && extraDirs.length === 1 ? extraDirs[0] : dir;
      return {found:matches[0], expected:proposedDir + name + suffix};
    }
    function font(index:number, family:string, option?:string) {
      const pathOption = /(?:^|,)\s*Path\s*=\s*\{?([^,{}]+)\}?/i.exec(option??"")?.[1].trim() ?? "";
      const prefix = pathOption ? pathOption.replace(/\/?$/, "/") : "";
      // A named library match is evidence of family availability, NOT a claim
      // that the embedded source and local font bytes are identical.
      if (!prefix && !/\.(ttf|otf)$/i.test(family) && pdfSupportedFamily(family)) {
        report(index,"unsupported",`Font ${family} · exact library family match; review before use`,undefined,{fontMatch:family});
        return;
      }
      for (const name of [family, ...[...(option??"").matchAll(/(?:^|,)\s*(?:BoldFont|ItalicFont|BoldItalicFont|UprightFont)\s*=\s*\{?([^,{}]+)\}?/gi)].map(m=>m[1].trim())]) {
        const asset = resolve(prefix+name, ["", ".otf", ".ttf"]);
        const historical=asset.found&&historicalFontMatch(asset.found);
        if(historical&&pdfSupportedFamily(historical)){
          report(index,"unsupported",`Font ${asset.found} · exact licensed historical static face; review this version before use`,
            asset.found,{fontMatch:historical});
          continue;
        }
        const extra = { proposedFallback: defaultFontName };
        report(index, asset.found ? "unsupported" : "missing-asset",
          `Font ${asset.found??name} ${asset.found?"found":"missing"} · proposed fallback: ${defaultFontName}; source font not automatically applied`,
          asset.found??asset.expected,extra);
      }
    }
    function dependency(index:number, name:string, argument:string, option?:string) {
      if(name==="geometry"){seenGeometryCommands++;paperOptions(argument);return;}
      if(name==="documentclass"){
        supportedClassCount++;
        if(/^(article|report|book)$/.test(argument.trim()))paperOptions(option);
        else paperAmbiguous=true;
      }
      if((name==="usepackage"||name==="RequirePackage")&&argument.split(",").map(v=>v.trim()).includes("geometry"))paperOptions(option);
      if(argument.split(",").some(v=>/^(lscape|pdflscape)$/.test(v.trim())))paperAmbiguous=true;
      if(name==="setmainfont" || name==="setsansfont" || name==="setmonofont" || name==="fontspec"){
        font(index,argument.trim(),option);return;
      }
      if(name==="graphicspath"){
        const dirs=[...argument.matchAll(/\{([^{}]+)\}/g)].map(m=>m[1].trim().replace(/\/$/,""));
        for(let directory of dirs){while(directory.startsWith("./"))directory=directory.slice(2);if(directory==="."){graphicDirs.push(dir);continue;}safePath(directory);graphicDirs.push(dir+directory+"/");}
        return;
      }
      for(const part of argument.split(",").map(v=>v.trim())){
        const isClass=name==="documentclass"||name==="LoadClass";
        const asset=resolve(part,["",isClass?".cls":".sty"]);
        if(!asset.found && (isClass ? /^(article|report|book)$/.test(part) : knownPackages.has(part)))continue;
        const kind=isClass?"Class":"Style";
        report(index,asset.found?"unsupported":"missing-asset",
          `${kind} ${asset.found??part} ${asset.found?"found":"missing"} · not applied; supported body still parsed; generated content not recovered`,asset.found??asset.expected);
        // Traverse dependency declarations only; no custom class/style code is
        // evaluated, expanded or injected into the document body.
        if(asset.found && sources.has(asset.found))visit(asset.found,false,true);
      }
    }
    const titleFields: { kind: ResumeNodeType; span: Span }[] = [];
    if(bodyOnly||definitionsOnly){
      const declarationEnd=definitionsOnly?source.length:start!.index;
      reachableDeclarations.set(file, source.slice(0,declarationEnd));
      for(let i=0;i<declarationEnd;){
        if(source[i]!=="\\"){i++;continue;}
        if(++tokenCount>100000)throw Error("TeX token expansion exceeds limit");
        const index=i, command=commandAt(source,i,declarationEnd);i=command.next;
        const opt=group(source,i,declarationEnd,"[","]");if(opt)i=opt.next;
        const arg=group(source,i,declarationEnd);
        if (arg && /^(documentclass|usepackage|RequirePackage|LoadClass|setmainfont|setsansfont|setmonofont|graphicspath|geometry)$/.test(command.name)) {
          dependency(index,command.name,value(arg),opt?value(opt):undefined);i=arg.next;
        } else if (/^(input|include)$/.test(command.name)) {
          if(!arg){report(index,"missing-content","Unsupported preamble input syntax");continue;}
          const asset=resolve(value(arg),["",".tex"]);
          report(index,asset.found?"unsupported":"missing-content",
            asset.found?"Preamble input found · macros not expanded":"Required preamble input missing",asset.found??asset.expected);i=arg.next;
          if(asset.found&&sources.has(asset.found))visit(asset.found,false,true);
        } else if(command.name==="newfontfamily"){
          // Recognize only a literal fontspec switch declaration, not its
          // implementation or arbitrary macro expansion.
          const match=/^\s*\\([a-zA-Z]+)\s*/.exec(source.slice(i,declarationEnd));
          const opt=match&&group(source,i+match[0].length,declarationEnd,"[","]");
          const family=match&&group(source,opt?.next??i+match[0].length,declarationEnd);
          if(match&&family&&!dynamicallyDefinedMacros.has(match[1])){
            if(declaredMacroNames.has(match[1]))declaredFontSwitches.delete(match[1]);
            else declaredFontSwitches.add(match[1]);
            declaredMacroNames.add(match[1]);
            font(index,value(family).trim(),opt?value(opt):undefined);i=family.next;
          }else report(index,"unsupported","Font declaration not applied; review source typography");
        } else if (/^(newcommand|renewcommand|providecommand|def|newenvironment|renewenvironment|DeclareRobustCommand)$/.test(command.name)) {
          const line=source.slice(index,source.indexOf("\n",index)<0?declarationEnd:Math.min(declarationEnd,source.indexOf("\n",index))).trim();
          const declared=(Object.keys(knownDialect) as DialectName[]).find(name=>line.includes("\\"+name));
          if (declared && (file!==entry||line!==knownDialect[declared].decl))dialect.delete(declared);
          const exactWholeWord=file===entry&&recognizedWholeWordFlow&&line===portableWholeWordFlowCommand;
          if ((!declared || !dialect.has(declared))&&!exactWholeWord)report(index,"unsupported","Preamble macro definition not expanded: "+command.name);
          if(arg&&/^(newcommand|renewcommand|providecommand|DeclareRobustCommand)$/.test(command.name)){
            const macro=/^\\([a-zA-Z]+)$/.exec(value(arg).trim())?.[1];
            if(macro){
              declaredMacroNames.add(macro);declaredFontSwitches.delete(macro);
              const arity=group(source,arg.next,declarationEnd,"[","]");
              const defaultArg=arity&&group(source,arity.next,declarationEnd,"[","]");
              const definition=group(source,defaultArg?.next??arity?.next??arg.next,declarationEnd);
              const safe=!!definition&&!!arity&&/^[1-9]$/.test(value(arity).trim())&&!defaultArg&&!declaredProseMacros.has(macro)&&
                !dynamicallyDefinedMacros.has(macro)&&plainTextWrapper(value(definition));
              declaredProseMacros.set(macro,safe);
            }
          }
          // Do not scan dependency-like tokens inside a macro definition.
          for(let count=0;count<4;count++){
            const g=group(source,i,declarationEnd)||group(source,i,declarationEnd,"[","]");
            if(!g)break;i=g.next;
          }
        } else if (arg && bodyOnly && /^(title|author|date)$/.test(command.name)) {
          titleFields.push({kind:command.name==="title"?"header":"paragraph",span:arg});i=arg.next;
        } else if (arg) i=arg.next;
      }
    }
    const declarationSource=definitionsOnly?source:source.slice(0,offset);
    if(bodyOnly||definitionsOnly){
      const observed=(declarationSource.match(/\\geometry\b/g)??[]).length;
      if(observed!==seenGeometryCommands)paperAmbiguous=true;
    }
    if(definitionsOnly){active.delete(file);return;}
    if(bodyOnly&&!issues.some(issue=>issue.kind==="missing-asset"&&/^(Class|Style) /.test(issue.message)))staticSource=staticTexTypography(preamble,[...reachableDeclarations.values()],[...sources.values()],
      [...files.keys()].some(path=>/(^|\/)article\.cls$/i.test(path)),[...files.keys()],new Map([...reachableDeclarations].filter(([path])=>/\.sty$/i.test(path))));
    if(bodyOnly&&staticSource?.baseSize!==undefined&&staticSource.normalBaselinePt!==undefined&&staticSource.paragraphGap!==undefined){
      // Standard article's literal minipage calls the kernel parbox restore,
      // which resets parskip to zero. This is not a generic environment
      // heuristic: require the independently recognized article and a closed
      // set of literal source commands/declarations, no local class or package
      // overrides, and no extra parskip mutation. Local style packages must
      // already satisfy the stricter static literal ink/dependency proof.
      const localStyleNames=[...files.keys()].filter(path=>/\.sty$/i.test(path)).map(path=>path.split("/").at(-1)!.slice(0,-4));
      const packages=new Set(["fontspec","geometry","enumitem","xcolor","hyperref","graphicx",...(staticSource.ink?localStyleNames:[])]);
      const loads=[...allFlowSources.matchAll(/\\(?:usepackage|RequirePackage)\s*\{([A-Za-z0-9,-]+)\}/g)];
      const commandCount=(name:string)=>(allFlowSources.match(new RegExp("\\\\"+name+"(?![A-Za-z])","g"))??[]).length;
      const commands=new Set(["documentclass","ProvidesPackage","usepackage","RequirePackage","geometry","setmainfont","newfontfamily","definecolor","hypersetup","setlength","parindent","parskip","pagestyle","raggedright","setlist","newcommand","begin","end","input","include","noindent","par","item","section","subsection","paragraph","textbf","textit","emph","underline","uline","sout","bfseries","mdseries","itshape","upshape","normalfont","normalsize","tiny","scriptsize","footnotesize","small","large","Large","LARGE","huge","Huge","color","colorbox","href","url","quad","qquad","hfill","vspace","rule","linewidth","newpage","textbullet","textemdash","textendash","textbackslash","textasciicircum","textasciitilde","textbar",...staticSource.wrappers.keys(),...staticSource.switches.keys()]);
      const declarations=[...allFlowSources.matchAll(/\\newcommand\s*\{\\([A-Za-z]+)\}/g)];
      const lengths=[...allFlowSources.matchAll(/\\setlength\s*\{\\(?:parindent|parskip)\}\s*\{[0-9.]+(?:pt|bp|mm|cm|in)\}/g)];
      standardMinipageZero=!localStyleNames.some(name=>!staticSource?.ink||!packages.has(name))&&
        ![...files.keys()].some(path=>/\.(?:cls|clo|ltx)$/i.test(path))&&loads.length===commandCount("usepackage")+commandCount("RequirePackage")&&loads.every(m=>m[1].split(",").every(p=>packages.has(p)))&&
        declarations.length===commandCount("newcommand")&&declarations.every(m=>staticSource?.wrappers.has(m[1]))&&
        lengths.length===commandCount("setlength")&&commandCount("parskip")===1&&
        [...allFlowSources.matchAll(/\\([A-Za-z]+)/g)].every(m=>commands.has(m[1]));
      // Standard kernel @arrayparboxrestore (called by @iiiminipage) also
      // restores left/rightskip to zero and parfillskip to @flushglue.
      // @trivlist uses the same rightskip/parfillskip for ordinary items.
      // Any body ragged-right command or unrecognized environment defeats
      // the alignment claim, even if its text was otherwise recoverable.
      const authoredRagged=(Array.from(reachableDeclarations.values()).join("\n").match(/\\raggedright(?![A-Za-z])/g)??[]).length;
      standardMinipageJustified=standardMinipageZero&&commandCount("raggedright")===authoredRagged&&
        [...allFlowSources.matchAll(/\\(?:begin|end)\s*\{([^{}]+)\}/g)].every(m=>["document","minipage","itemize"].includes(m[1]));
      // A standard top-level ragged-right paragraph has infinite
      // rightskip, default first-pass line penalties and ordinary source
      // spaces. Ulem/other underline implementations are not equivalent
      // to the kernel single-word underline box.
      standardMainRagged=standardMinipageJustified&&authoredRagged===1&&
        !/\\(?:uline|sout|url)(?![A-Za-z])/u.test(allFlowSources)&&
        !!staticSource.ink?.linkColor&&staticSource.ink.underlineLinks===false;

    }
    let runs: RichTextRun[] = [];
    let kind: ResumeNodeType = "paragraph";
    let previousBoundary:ParagraphBoundary|undefined=incoming?.paragraph?{...incoming.paragraph,end:offset}:undefined;
    let previousColumnSkip:LiteralColumnSkip|undefined=incoming?.columnSkip?{...incoming.columnSkip,end:offset}:undefined;
    let scopedDisplay:{start:number;end:number;font:string}|undefined;
    let inlinePlainStart:number|undefined,literalItemStart:number|undefined;
    let literalBoldTitle:{start:number;end:number;text:string}|undefined;
    const literalPitch=(id:string,distancePt:number,basis:NonNullable<TexSourceRowTypography["baselinePitch"]>["basis"])=>Number.isFinite(distancePt)&&distancePt>0&&distancePt<=120?{previousSourceId:id,distancePt:Math.round(distancePt*10000)/10000,basis}:undefined;
    let layoutReported=false;
    function layoutNotice(index:number){
      previousBoundary=undefined;
      if(layoutReported)return;layoutReported=true;
      report(index,"unsupported","Explicit TeX typography and positioning not applied where unverified · review hierarchy and layout");
    }
    const environmentStack: {name:string;index:number;listProof?:boolean;items?:number;beginOffset?:number;entranceRole?:string;entranceParagraph?:string;firstBoundary?:boolean;markerColor?:string;minipageZero?:boolean}[]=[];
    const minipageScope=():boolean|undefined=>{const scopes=environmentStack.filter(s=>s.name==="minipage");return scopes.length?inheritedMinipage!==false&&scopes.every(s=>s.minipageZero===true):inheritedMinipage;};
    const paragraphGap=()=>{const local=minipageScope();return local===undefined?staticSource?.paragraphGap:local?0:undefined;};
    const normalPitchForScope=()=>{const gap=paragraphGap();return gap!==undefined&&staticSource?.normalBaselinePt!==undefined?staticSource.normalBaselinePt+gap:undefined;};
    const listBoundaryGapForScope=()=>{const gap=paragraphGap();return gap!==undefined&&staticSource?.list&&staticSource.paragraphGap!==undefined?Math.round((staticSource.list.boundaryGap-staticSource.paragraphGap+gap)*10000)/10000:undefined;};
    let previousRole:RowBoundary|undefined=incoming?.role?{...incoming.role,end:offset}:undefined;
    let previousList:RowBoundary|undefined=incoming?.list?{...incoming.list,end:offset}:undefined;
    const lastId=()=>expandedNodes?"tex-"+(expandedNodes-1):undefined;
    const whitespaceOnly=(a:number,b:number)=>a<=b&&/^\s*$/.test(source.slice(a,b));
    const literalWhitespaceOnly=(a:number,b:number)=>a<=b&&/^\s*$/.test(original.slice(a,b));
    // Move only a proved last-row boundary across a literal input token. The
    // physical offsets are rebased to the receiving file; row IDs and source
    // provenance remain those actually emitted by the ordinary parser.
    const carryAt=(position:number):LiteralInputCarry=>{
      const last=lastId(),valid=(b:RowBoundary|undefined)=>b!==undefined&&b.id===last&&literalWhitespaceOnly(b.end,position);
      return {...(valid(previousBoundary)?{paragraph:previousBoundary}:{}),...(valid(previousRole)?{role:previousRole}:{}),...(valid(previousList)?{list:previousList}:{}),...(valid(previousColumnSkip)?{columnSkip:previousColumnSkip}:{})};
    };
    const implicitOrdinaryEnd=(index:number,depth:number,inline:boolean,raw:boolean,math:boolean)=>
      standardMinipageZero&&depth===0&&!inline&&!raw&&!math&&kind==="paragraph"&&!!previousBoundary&&previousBoundary.id===lastId()&&
      inlinePlainStart!==undefined&&literalWhitespaceOnly(previousBoundary.end,inlinePlainStart)&&
      environmentStack.every(s=>s.name==="minipage")&&minipageScope()!==false&&runs.some(r=>r.text.trim())?index:undefined;
    const literalBodyAt=(end:number)=>{
      if(inlinePlainStart===undefined||inlinePlainStart>end)return false;
      const literal=original.slice(inlinePlainStart,end);
      return !/[\\{}$%~]/u.test(literal)&&!!literal.trim()&&runs.map(r=>r.text).join("").trim()===literal.trim().replace(/\s+/gu," ");
    };
    const flush = (explicitEnd?:number,parContext?:{index:number;depth:number;marks:Marks},firstBaselineOnly=false,markedParagraphClosed=false,literalItemEnd?:number) => {
      const list=environmentStack.at(-1),normalPitch=normalPitchForScope(),listBoundaryGap=listBoundaryGapForScope();
      const previous=lastId(),style=uniformSource(runs);
      const sameBase=style.size!==undefined&&style.size===staticSource?.baseSize&&style.lineHeight!==undefined;
      const proof=kind==="bullet"&&list?.name==="itemize"&&list.listProof&&sameBase&&minipageScope()!==false&&staticSource?.list?
        list.items===1&&list.firstBoundary&&list.entranceRole===previous&&listBoundaryGap!==undefined?
          {spaceBefore:listBoundaryGap!,gapBasis:"literal-list-boundary" as const,previousSourceId:previous}:
        (list.items??0)>1&&previous&&sourceTypography[previous]?.size===style.size?
          {spaceBefore:staticSource.list.itemGap,gapBasis:"literal-item-gap" as const,previousSourceId:previous}:undefined:undefined;
      // A simple display-size group which has already closed when the
      // explicit outer \par runs uses the ordinary article paragraph
      // baseline. The display size must never become an inferred baseline.
      const scoped=!!(scopedDisplay&&parContext?.depth===0&&style.size!==undefined&&style.size!==staticSource?.baseSize&&style.font===scopedDisplay.font&&parContext.marks.sourceSize===staticSource?.baseSize&&parContext.marks.sourceLeading!==undefined&&whitespaceOnly(scopedDisplay.end,parContext.index));
      const visible=runs.some(r=>r.text.trim()),ordinary=visible&&kind==="paragraph"&&(sameBase||scoped)&&(explicitEnd!==undefined||firstBaselineOnly)&&!environmentStack.some(scope=>/^(itemize|enumerate|description|tabular|multicols|array|math)$/.test(scope.name));
      const pitch=ordinary&&previousBoundary&&previous===previousBoundary.id&&normalPitch!==undefined?literalPitch(previousBoundary.id,previousBoundary.kind==="section"?(previousBoundary.exitPitchPt??NaN):normalPitch,previousBoundary.kind==="section"?"literal-section-exit":"literal-paragraph"):undefined;
      // The literal body must really end at this paragraph boundary; an
      // unsupported or locally positioned trailing command cannot certify
      // the final baseline. Raw source comparison also rejects comments,
      // discretionary commands and arbitrary manual line breaks.
      const plainBody=ordinary&&sameBase&&!!style.font&&standardMinipageZero&&inlinePlainStart!==undefined&&minipageScope()!==false&&environmentStack.every(s=>s.name==="minipage")&&
        explicitEnd!==undefined&&literalBodyAt(parContext?.index??explicitEnd);
      // A synthetic file-EOF boundary carries baseline context but is not
      // a literal paragraph termination for the ragged marked line model.
      // TeX may retain a different paragraph fill when returning from input.
      const markedLiteralGrammar=ordinary&&sameBase&&style.font===staticSource?.mainFont&&style.weight===400&&!style.italic&&
        standardMainRagged&&minipageScope()===undefined&&environmentStack.length===0&&inlinePlainStart!==undefined&&explicitEnd!==undefined&&
        proveLiteralMarkedRagged(original.slice(inlinePlainStart,parContext?.index??explicitEnd),runs);
      const literalMarkedRagged=markedParagraphClosed&&markedLiteralGrammar;
      const literalMarkedNaturalPrefix=!markedParagraphClosed&&markedLiteralGrammar&&pitch?.basis==="literal-section-exit";
      // A standard literal itemize entrance invokes kernel unskip/par; unlike
      // input-file EOF it really closes the preceding ordinary paragraph.
      // Only the exact plain top-level ragged body can prove natural sentence
      // glue, never arbitrary local spacefactor or a guessed line boundary.
      const literalListClosure=explicitEnd!==undefined&&/^\\begin\s*\{itemize\}(?!\s*\[)/u.test(original.slice(explicitEnd));
      const sentenceSpaces=plainBody&&(markedParagraphClosed||literalListClosure)&&standardMainRagged&&minipageScope()===undefined&&environmentStack.length===0&&
        style.font===staticSource?.mainFont&&style.weight===400&&!style.italic?proveLiteralSentenceSpaces(original.slice(inlinePlainStart!,parContext?.index??explicitEnd),runs):[];
      const samePrior=previous&&style.font&&sourceTypography[previous]?.font===style.font&&sourceTypography[previous]?.size===style.size&&sourceTypography[previous]?.lineHeight===style.lineHeight;
      const paragraphListPitch=kind==="bullet"&&list?.name==="itemize"&&list.listProof&&sameBase&&standardMinipageZero&&minipageScope()!==false&&list.items===1&&list.firstBoundary&&
        list.entranceParagraph===previous&&previous!==undefined&&samePrior&&listBoundaryGap!==undefined&&staticSource?.normalBaselinePt!==undefined?
        literalPitch(previous,staticSource.normalBaselinePt+listBoundaryGap,"literal-paragraph-list-entry"):undefined;
      const listParagraphPitch=ordinary&&sameBase&&standardMinipageZero&&minipageScope()!==false&&environmentStack.every(s=>s.name==="minipage")&&literalBoldTitle&&parContext?.depth===0&&
        literalWhitespaceOnly(literalBoldTitle.end,parContext.index)&&literalBoldTitle.text===runs.map(r=>r.text).join("").trim()&&style.weight===700&&!style.italic&&
        runs.filter(r=>r.text.trim()).every(r=>r.bold&&!r.italic&&!r.href&&r.spacePt===undefined&&r.sizePt===undefined)&&
        !!previousList&&previousList.id===previous&&previous!==undefined&&literalWhitespaceOnly(previousList.end,literalBoldTitle.start)&&samePrior&&listBoundaryGap!==undefined&&staticSource?.normalBaselinePt!==undefined?
        literalPitch(previous,staticSource.normalBaselinePt+listBoundaryGap,"literal-list-paragraph-entry"):undefined;
      const marker=staticSource?.list?.marker;
      const plainMarker=marker&&(({color,...rest})=>rest)(marker);
      const roleListPitch=proof?.gapBasis==="literal-list-boundary"&&previousRole?.id===previous&&previous!==undefined&&
        staticSource?.normalBaselinePt!==undefined&&staticSource.list&&sourceTypography[previous]?.font===style.font&&sourceTypography[previous]?.size===style.size?
        literalPitch(previous,staticSource.normalBaselinePt+listBoundaryGap!,"literal-role-list-entry"):undefined;
      const itemize=kind==="bullet"&&list?.name==="itemize"&&list.listProof&&sameBase&&marker&&
        environmentStack.filter(x=>x.name==="itemize").length===1&&style.font===marker.font&&style.size===marker.sizePt&&
        runs.filter(r=>r.text.trim()).every(r=>!r.bold&&!r.italic&&r.sizePt===undefined)?{...plainMarker!,...(marker.color&&list.markerColor===marker.color&&runs.filter(r=>r.text.trim()).every(r=>!!(r.color??runSource.get(r)?.sourceColor))?{color:marker.color}:{})}:undefined;
      const topSkip=(bodyOnly||firstDisplayInput)&&expandedNodes===0&&ordinary&&scoped&&scopedDisplay&&whitespaceOnly(offset,scopedDisplay.start)&&
        staticSource?.topSkipPt!==undefined&&style.font===scopedDisplay.font&&style.weight===700&&!style.italic&&
        runs.filter(r=>r.text.trim()).every(r=>r.bold&&!r.href&&!r.italic&&r.sizePt===undefined&&r.spacePt===undefined)?
        {distancePt:staticSource.topSkipPt,basis:"literal-article-first-display" as const}:undefined;
      const justified=standardMinipageJustified&&minipageScope()===true&&sameBase&&!!style.font&&
        (kind==="paragraph"&&environmentStack.every(s=>s.name==="minipage")||kind==="bullet"&&list?.name==="itemize"&&list.listProof&&!!staticSource?.list&&environmentStack.filter(s=>s.name==="itemize").length===1)&&
        runs.map(r=>r.text).join("").trim().split(/\s+/u).length>1&&runs.every(r=>r.spacePt===undefined&&r.sizePt===undefined)?{align:"justify" as const}:undefined;
      const literalItem=literalItemStart!==undefined&&literalItemEnd!==undefined?original.slice(literalItemStart,literalItemEnd):"";
      const literalLinked=standardMainRagged&&minipageScope()===undefined&&kind==="bullet"&&environmentStack.length===1&&list?.name==="itemize"&&list.listProof&&
        itemize&&sameBase&&style.font===staticSource?.mainFont&&style.weight===400&&!style.italic&&proveLiteralLinkedBullet(literalItem,runs);
      const literalPlainRagged=standardMainRagged&&minipageScope()===undefined&&sameBase&&style.font===staticSource?.mainFont&&style.weight===400&&!style.italic&&
        (kind==="bullet"&&environmentStack.length===1&&itemize||kind==="paragraph"&&plainBody&&(markedParagraphClosed||literalListClosure)&&environmentStack.length===0)&&
        (()=>{const raw=(kind==="bullet"?literalItem:original.slice(inlinePlainStart!,parContext?.index??explicitEnd)).trim(),text=runs.map(r=>r.text).join("").trim();
          return /^[A-Za-z0-9.,:;!?()'"\- \t\r\n]+$/u.test(raw)&&!/\n[ \t\r]*\n/u.test(raw)&&raw.replace(/\s+/gu," ")===text&&
            runs.every(r=>!r.href&&!r.bold&&!r.italic&&!r.underline&&!r.strike&&!r.color&&r.sizePt===undefined&&r.spacePt===undefined);})();
      emit(kind,runs,undefined,{...proof,...justified,...(literalPlainRagged?{literalPlainRagged:true as const}:{}),...(literalLinked?{literalLinkedBullet:true as const}:{}),...(literalMarkedRagged?{literalRaggedMarked:true as const}:{}),...(literalMarkedNaturalPrefix?{literalMarkedNaturalPrefix:true as const}:{}),...(sentenceSpaces.length?{literalSentenceSpaces:sentenceSpaces}:{}),...(topSkip?{topSkip}:{}),...(roleListPitch||paragraphListPitch||listParagraphPitch||pitch?{baselinePitch:roleListPitch??paragraphListPitch??listParagraphPitch??pitch}:{}),...(itemize?{itemize}:{})});
      if(visible)previousBoundary=ordinary&&explicitEnd!==undefined&&lastId()?{id:lastId()!,end:explicitEnd,kind:"regular",...(plainBody?{ordinaryBody:true as const}:{})}:undefined;
      runs = []; kind = "paragraph";scopedDisplay=undefined;inlinePlainStart=undefined;literalItemStart=undefined;literalBoldTitle=undefined;
    };
    function put(text: string, marks: Marks) {
      text=text.replace(/\s+/g," ");
      if(!text)return;
      const last=runs.at(-1);
      if(last?.text.endsWith(" ")&&text.startsWith(" ")) text=text.slice(1);
      if(!text)return;
      const {sourceFont,sourceSize,sourceLeading,sourceColor,...richMarks}=marks;
      if(richMarks.color===undefined)delete richMarks.color;
      const observed={sourceFont,sourceSize,sourceLeading,sourceColor};
      const previous=runs.at(-1),old=previous&&runSource.get(previous);
      if(previous&&previous.spacePt===undefined&&richMarks.spacePt===undefined&&previous.href===richMarks.href&&previous.color===richMarks.color&&previous.sizePt===richMarks.sizePt&&["bold","italic","underline","strike"].every(k=>previous[k as keyof Omit<RichTextRun,"text">]===richMarks[k as keyof Omit<RichTextRun,"text">])&&
        old?.sourceFont===sourceFont&&old?.sourceSize===sourceSize&&old?.sourceLeading===sourceLeading&&old?.sourceColor===sourceColor)previous.text+=text;
      else {const run={text,...richMarks};runs.push(run);runSource.set(run,observed);}
    }
    function parseRange(from:number,end:number,initial:Marks,depth:number,inline=false,literal=false){
      if(depth>DEPTH)throw Error("TeX group nesting exceeds limit");
      let marks={...initial};
      let raw=literal,math=false;
      for(let i=from;i<end;){
        if(++tokenCount>100000)throw Error("TeX token expansion exceeds limit");
        if(source[i]==="{"){
          const span=group(source,i,end)!;
          // One optional independently declared literal face switch before
          // the standard size command. Unknown/font-option/macro switches
          // cannot supply first-display or paragraph baseline evidence.
          const display=/^(?:\\([A-Za-z]+)\s*)?\\(?:small|large|Large|LARGE|huge|Huge)(?:(?:\s*\\(?:bfseries|mdseries|itshape|upshape)\b)|(?:\s*\\color\{[A-Za-z]+\}))*\s+[^\\{}\r\n]+\s*$/u.exec(source.slice(span.start,span.end));
          const displayFont=display?.[1]?staticSource?.switches.get(display[1]):marks.sourceFont;
          const simpleDisplay=depth===0&&!inline&&!raw&&!math&&!!display&&!!displayFont&&marks.sourceSize===staticSource?.baseSize&&marks.sourceLeading!==undefined&&runs.every(r=>!r.text.trim());
          parseRange(span.start,span.end,marks,depth+1,inline,raw||math);
          if(simpleDisplay)scopedDisplay={start:i,end:span.next,font:displayFont!};
          i=span.next;continue;
        }
        if(source[i]==="}")throw Error("Unmatched TeX group");
        if(source[i]!=="\\"){
          let stop=i+1;
          while(stop<end&&!/[\\{}]/.test(source[stop]))stop++;
          let tokenEnd=i;
          for(const token of source.slice(i,stop).split(/(\n[ \t\r]*\n)/)){
            tokenEnd+=token.length;
            if(!inline && /^\n[ \t\r]*\n$/.test(token))flush(tokenEnd,undefined,false,literalWhitespaceOnly(tokenEnd-token.length,tokenEnd)&&depth===0&&!raw&&!math);
            else {
             if(depth===0&&!inline&&!raw&&!math&&kind==="paragraph"&&inlinePlainStart===undefined&&runs.every(r=>!r.text.trim())&&token.trim()&&!/^\s*\$/u.test(token))inlinePlainStart=tokenEnd-token.length+token.search(/\S/u);
             for(const part of token.split(/(\$\$|\$)/)){
              if(part==="$"||part==="$$"){math=!math;put(part,marks);}
              else {
                const visible=part.replaceAll("~"," ");
                if(conventionalDashes&&!raw&&!math&&/-{4,}/.test(visible))
                  report(i,"unsupported","Ambiguous dash run retained literally; review source typography");
                put(conventionalDashes&&!raw&&!math?proseDashes(visible):visible,marks);
              }
             }
            }
          }
          i=stop;continue;
        }
        const index=i, command=commandAt(source,i,end);i=command.next;
        const cmd=command.name.length>1 ? command.name.replace(/\*$/,"") : command.name;
        const option=cmd!=="verb"&&/^[a-z]/i.test(cmd) ? group(source,i,end,"[","]") : undefined;if(option)i=option.next;
        const arg=()=>{const g=group(source,i,end);if(g)i=g.next;return g};
        const parseArg=(g:Span|undefined,m:Marks=marks,preserveLiteral=raw||math)=>{
          if(g)parseRange(g.start,g.end,m,depth+1,true,preserveLiteral);
          else report(index,"unsupported","Missing argument for TeX command: "+cmd);
        };
        const requireArg=()=>{const g=arg();if(!g)throw Error("Missing required argument: "+cmd);return g};
        if(cmd==="ResumeAIInlineHeading"){
          const label=requireArg(),content=value(label),allowed=new Set(["fontspec","fontsize","selectfont","bfseries","mdseries","itshape","upshape","addfontfeatures","color","setlength","spaceskip","fontdimen","font","textbf","textit","emph","underline","uline","sout","href","url","textemdash","textendash","textbackslash","textasciicircum","textasciitilde","textbar","ResumeAIRunSpace","ResumeAIRunSize",...declaredFontSwitches]);
          // The portable dialect is a literal space and scoped visible label.
          // The writer emits it immediately before the same paragraph's par.
          // Never interpret an unknown/redefined macro or claim hidden layout.
          const eligible=recognizedInlineHeading&&!inline&&!raw&&!math&&!option&&kind==="paragraph"&&runs.some(r=>r.text.trim())&&
            environmentStack.every(s=>s.name==="minipage")&&/^\s*\\par(?![A-Za-z])/u.test(source.slice(i,end))&&
            [...content.matchAll(/\\([A-Za-z]+)/g)].every(m=>allowed.has(m[1]));
          if(!eligible){
            const gap=runs.some(r=>r.text.trim())&&!runs.at(-1)?.text.endsWith(" ");if(gap)put(" ",marks);parseArg(label);
            report(index,recognizedInlineHeading?"unsupported":"missing-content","Unverified inline heading relation · visible label retained inline");continue;
          }
          const title=runs;runs=[];const issueStart=issues.length;parseArg(label);const heading=runs;runs=[];
          if(!heading.some(r=>r.text.trim())||issues.slice(issueStart).some(x=>x.kind==="missing-content")){
            runs=[...title,{text:" "},...heading];report(index,"unsupported","Unverified inline heading label · visible content retained");continue;
          }
          emit("paragraph",title);const prior=lastId();emit("section",heading,undefined,{...(prior?{inlineAfterSourceId:prior}:{})});
          previousBoundary=previousRole=previousList=undefined;inlinePlainStart=undefined;
          report(index,"unsupported","Portable inline section content recovered · same-region layout requires explicit review");continue;
        }
        if(cmd==="ResumeAIPreferWholeWords"){
          if(!recognizedWholeWordFlow||option||raw||math){
            report(index,"missing-content","Unverified native whole-word preference cannot be safely recovered");continue;
          }
          layoutNotice(index);continue;
        }
        if(cmd==="ResumeAIHangingBullet"){
          if(!recognizedHangingMarker||inline){
            for(let n=0;n<5;n++)if(!arg())break;
            report(index,"missing-content","Unverified hanging marker command cannot be safely recovered");continue;
          }
          flush();const indent=value(requireArg()),inset=value(requireArg()),marker=value(requireArg()),color=value(requireArg());
          if(!validPortableHangingMarker(indent,inset,marker,color))throw Error("Invalid reviewed native marker geometry");
          parseArg(requireArg());emit("bullet",runs);runs=[];
          report(index,"unsupported","Native marker text recovered · review list styling and indentation");
          continue;
        }
        if(cmd==="ResumeAIPlainTrailingDetail"||cmd==="ResumeAIStyledTrailingDetail"){
          const plain=cmd==="ResumeAIPlainTrailingDetail";
          if(!(plain?recognizedPlainDetail:recognizedStyledDetail)||inline){
            for(let n=0;n<2;n++)if(!arg())break;
            report(index,"missing-content","Unverified trailing-detail command cannot be safely recovered");continue;
          }
          flush();parseArg(requireArg());const title=runs;runs=[];
          parseArg(requireArg());const detailRuns=runs;runs=[];
          const text=detailRuns.map(r=>r.text).join("").trim();
          const plainText=plain&&text.length>0&&text.length<=trailingDetailMax&&
            !/[\u0000-\u001f\u007f-\u009f]/u.test(text)&&title.some(r=>r.text.trim())&&
            detailRuns.every(r=>!r.href&&r.sizePt===undefined&&r.spacePt===undefined&&!r.color&&
              !!r.bold===!!marks.bold&&!!r.italic===!!marks.italic&&!!r.underline===!!marks.underline&&!!r.strike===!!marks.strike);
          if(plainText)emit("paragraph",title,{trailingDetail:{text}});
          else{
            report(index,"unsupported","Trailing detail layout or typography requires review · visible label and link retained inline");
            const gap=title.length&&detailRuns.length&&!/\s$/u.test(title.at(-1)!.text)&&!/^\s/u.test(detailRuns[0].text)?[{text:" "}]:[];
            emit("paragraph",[...title,...gap,...detailRuns]);
          }
          continue;
        }
        if(cmd==="ResumeAIRunSpace"){
          const rawWidth=requireArg();
          if(!portableInlineSpace){report(index,"unsupported","Unverified inline-space command retained as ordinary whitespace");put(" ",marks);continue;}
          const spacePt=portableInlineSpaceValue(value(rawWidth));
          if(spacePt===undefined)throw Error("Invalid reviewed inline space width");
          if(marks.color||marks.sizePt!==undefined||marks.bold||marks.italic||marks.underline||marks.strike){report(index,"unsupported","Decorated inline spacing retained as ordinary marked whitespace");put(" ",marks);continue;}
          runs.push({text:" ",spacePt,...(marks.href?{href:marks.href}:{})});
          continue;
        }
        if(cmd==="ResumeAIRunSize"){
          if(!portableInlineSize){
            for(let n=0;n<2;n++)if(!arg())break;
            report(index,"missing-content","Unverified inline-size command cannot be safely recovered");
            continue;
          }
          const sizePt=portableInlineSizeValue(value(requireArg())),body=requireArg();
          if(sizePt===undefined)throw Error("Invalid reviewed inline text size");
          parseArg(body,{...marks,sizePt,sourceSize:sizePt,sourceLeading:undefined});
          continue;
        }
        if(Object.hasOwn(textMarks,cmd)){
          const content=arg();
          const boldTitle=command.name==="textbf"&&!!content&&!option&&depth===0&&!inline&&!raw&&!math&&kind==="paragraph"&&runs.every(r=>!r.text.trim())&&
            value(content).trim()===value(content)&&!!value(content)&&!/[\\{}$%~\r\n]/u.test(value(content));
          parseArg(content,{...marks,[textMarks[cmd]]:true});
          if(boldTitle)literalBoldTitle={start:index,end:i,text:value(content!)};
          continue;
        }
        if(cmd==="texttt"){layoutNotice(index);parseArg(requireArg(),{...marks,sourceFont:undefined},true);continue;}
        if(cmd==="ttfamily"){raw=true;marks.sourceFont=undefined;layoutNotice(index);continue;}
        if(cmd==="rmfamily"||cmd==="sffamily"){raw=literal;marks.sourceFont=cmd==="rmfamily"?staticSource?.mainFont:undefined;layoutNotice(index);continue;}
        if(cmd==="("||cmd==="["){math=true;report(index,"unsupported","Math formatting not applied");continue;}
        if(cmd===")"||cmd==="]"){math=false;continue;}
        if(cmd==="detokenize"){
          report(index,"unsupported","Literal TeX argument retained without execution");
          put(value(requireArg()),marks);continue;
        }
        if(cmd==="string"){
          report(index,"unsupported","Literal TeX token retained without execution");
          const hyphens=/^-+/.exec(source.slice(i,end))?.[0];
          if(hyphens){put(hyphens,marks);i+=hyphens.length;}
          else report(index,"missing-content","Non-dash literal token cannot be safely recovered");
          continue;
        }
        if(cmd==="verb"){
          report(index,"missing-content","Verbatim TeX command cannot be safely recovered");
          const delimiter=source[i];
          const close=delimiter&&!/\s/.test(delimiter)?source.indexOf(delimiter,i+1):-1;
          if(close<0||close>=end)throw Error("Unclosed verbatim TeX command");
          put(source.slice(i+1,close),marks);i=close+1;continue;
        }
        if(cmd==="href"||cmd==="url"){
          const target=requireArg();
          const href=safeHref(value(target).replace(/\\([%#&_{}$])/g,"$1"));
          const label=cmd==="href"?requireArg():target;
          if(!href)report(index,"unsupported","Unsafe or relative link omitted");
          const linkMarks=href?{...marks,href,sourceColor:staticSource?.ink?.linkColor}:marks;
          if(href&&staticSource?.ink?.linkColor)delete linkMarks.color;
          if(cmd==="url")put(value(target).replace(/\\([%#&_{}$])/g,"$1"),linkMarks);
          else parseArg(label,linkMarks,raw||math||value(label)===value(target));
          continue;
        }
        if(Object.hasOwn(symbols,cmd)){if(/^[a-z]/i.test(cmd)){const empty=group(source,i,end);if(empty&&empty.start===empty.end)i=empty.next;}put(symbols[cmd],marks);continue;}
        if(cmd==="bfseries"||cmd==="itshape"||cmd==="em"||cmd==="normalfont"||cmd==="mdseries"||cmd==="upshape"){
          if(cmd==="bfseries")marks.bold=true;
          if(cmd==="itshape"||cmd==="em")marks.italic=true;
          if(cmd==="normalfont"){marks={...sourceMarks(),sourceSize:marks.sourceSize,sourceLeading:marks.sourceLeading,sourceColor:marks.sourceColor,...(marks.color?{color:marks.color}:{})};raw=literal;}
          if(cmd==="mdseries")delete marks.bold;
          if(cmd==="upshape")delete marks.italic;
          while(i<end&&/[ \t]/.test(source[i]))i++;continue;
        }
        if(cmd==="input"||cmd==="include"){
          if(inline){arg();report(index,"missing-content","Nested inline TeX input cannot be safely staged");continue;}
          flush();
          const g=arg();
          const bare=g?null:/^\s*([^\s\\{}]+)/.exec(source.slice(i,end));
          if(bare)i+=bare[0].length;
          if(!g&&!bare){report(index,"missing-content","Referenced TeX content path was not understood");continue;}
          const name=g?value(g):bare![1];
          const asset=resolve(name,["",".tex"]);
          // A standalone, braced literal input line gives a complete source
          // boundary, unlike include (which can start a page), inline input,
          // an open list, a local style command or unknown/missing content.
          // The file and containing input line must both end normally. Their
          // literal line ends are the same ordinary paragraph boundary as a
          // blank line in a loose document; no arbitrary EOF is a paragraph.
          const first=cmd==="input"&&!!g&&depth===0&&(bodyOnly||firstDisplayInput)&&expandedNodes===0&&environmentStack.length===0&&whitespaceOnly(offset,index);
          const scope=minipageScope(),lineStart=source.lastIndexOf("\n",index-1)+1,lineEnd=source.indexOf("\n",i);
          const child=asset.found&&sources.get(asset.found);
          const childOriginal=asset.found&&decoder.decode(files.get(asset.found)!);
          const literal=standardMinipageZero&&literalInputsComplete&&command.name==="input"&&!!g&&!option&&!raw&&!math&&depth===0&&
            marks.sourceFont===staticSource?.mainFont&&marks.sourceSize===staticSource?.baseSize&&marks.sourceLeading!==undefined&&!marks.bold&&!marks.italic&&!marks.href&&marks.sourceColor===staticSource?.ink?.defaultColor&&
            (scope!==false)&&environmentStack.every(s=>s.name==="minipage")&&
            literalWhitespaceOnly(lineStart,index)&&lineEnd>=0&&literalWhitespaceOnly(i,lineEnd)&&typeof child==="string"&&child.endsWith("\n")&&
            typeof childOriginal==="string"&&uncomment(childOriginal.trimEnd().split(/\r?\n/).at(-1)??"")===(childOriginal.trimEnd().split(/\r?\n/).at(-1)??"")&&
            !/\\(?:begin|end)\s*\{document\}/.test(child);
          const outgoing=literal?carryAt(index):undefined;
          previousBoundary=previousRole=previousList=previousColumnSkip=undefined;
          if(!asset.found||!sources.has(asset.found)||!/\.tex$/i.test(asset.found))report(index,"missing-content","Referenced TeX content was not imported",asset.found??asset.expected);
          else {
            const issueStart=issues.length;
            const resumed=visit(asset.found,false,false,first,scope===undefined?undefined:cmd==="input"&&!!g&&scope===true,literal,outgoing);
            if(literal&&resumed&&!issues.slice(issueStart).some(issue=>issue.kind==="missing-content"||issue.kind==="missing-asset")){
              if(bodyOnly&&environmentStack.length===0)literalInputSites.push({parent:file,child:asset.found,lineStart,lineEnd});
              previousBoundary=resumed.paragraph?{...resumed.paragraph,end:i}:undefined;
              previousRole=resumed.role?{...resumed.role,end:i}:undefined;
              previousList=resumed.list?{...resumed.list,end:i}:undefined;
              previousColumnSkip=resumed.columnSkip?{...resumed.columnSkip,end:i}:undefined;
            }
          }
          continue;
        }
        if(cmd==="includegraphics"){
          const g=arg(),name=g?value(g).trim():"Graphic";
          const asset=g?resolve(name,["",".png",".jpg",".jpeg",".pdf"],graphicDirs):undefined;
          report(index,asset?.found?"unsupported":"missing-asset",
            asset?.found?`${asset.found} found · photo not automatically applied`:`${name} missing · photo omitted`,asset?.found??asset?.expected);
          continue;
        }
        const wrapper=staticSource?.wrappers.get(cmd);
        if(!inline&&wrapper){
          // A literal wrapper with positive vspace followed by a scoped
          // heading and outer par DOES NOT end a preceding horizontal
          // paragraph. Preserve the relationship only when the actual
          // parser still holds an ordinary, unbroken plain paragraph, its
          // entire literal source and one normal lexical separator match,
          // and the containing standard minipage is independently proved.
          // This is source evidence, never macro execution or a visual guess.
          const priorStyle=uniformSource(runs),priorVisible=runs.map(r=>r.text).join("");
          const literalPrior=inlinePlainStart===undefined?undefined:original.slice(inlinePlainStart,index);
          const separator=literalPrior?.match(/[ \t\r\n]+$/u)?.[0];
          const horizontal=wrapper.kind==="section"&&!!wrapper.spacing&&wrapper.spacing.prePt>0&&standardMinipageZero&&minipageScope()===true&&
            environmentStack.every(s=>s.name==="minipage")&&depth===0&&!raw&&!math&&!option&&command.name===cmd&&kind==="paragraph"&&
            priorStyle.font===staticSource?.mainFont&&priorStyle.size===staticSource?.baseSize&&priorStyle.lineHeight!==undefined&&priorStyle.weight===400&&!priorStyle.italic&&
            runs.every(r=>!r.href&&!r.bold&&!r.italic&&!r.underline&&!r.strike&&r.spacePt===undefined&&r.sizePt===undefined)&&
            !!literalPrior&&!!separator&&(separator.match(/\n/g)??[]).length<=1&&!/[\\{}$%~]/u.test(literalPrior)&&!/\n[ \t\r]*\n/u.test(literalPrior)&&
            priorVisible.trim()===literalPrior.trim().replace(/\s+/gu," ")&&priorVisible.endsWith(" ");
          // The preceding section's first-prose baseline is independent
          // of the eventual inline heading. This literal paragraph is still
          // in horizontal mode: preserve only its first-baseline pitch,
          // never synthesize a paragraph ending or a subsequent role/list
          // boundary. The existing inline relation must remain unchanged.
          const firstBaselineOnly=horizontal&&previousBoundary?.kind==="section"&&previousBoundary.id===lastId()&&
            inlinePlainStart!==undefined&&literalWhitespaceOnly(previousBoundary.end,inlinePlainStart);
          const before=expandedNodes;flush(undefined,undefined,firstBaselineOnly);
          const inlinePredecessor=horizontal&&expandedNodes===before+1?lastId():undefined;
          const normalPitch=normalPitchForScope(),listBoundaryGap=listBoundaryGapForScope();
          if(wrapper.kind==="section"){
            const size=staticSource?.size(wrapper.size),headingArg=requireArg();parseArg(headingArg,{...marks,bold:true,sourceSize:size?.size,sourceLeading:size?.lineHeight,...(wrapper.colorName?{sourceColor:staticSource?.ink?.colors.get(wrapper.colorName),color:undefined}:{})});
            const spacing=wrapper.spacing,known=spacing&&normalPitch!==undefined&&size?.size!==undefined&&staticSource?.baseSize!==undefined&&size.size<=staticSource.baseSize*1.3&&
              runs.some(r=>r.text.trim())&&!environmentStack.some(scope=>/^(itemize|enumerate|description|tabular|multicols|array|math)$/.test(scope.name));
            const prior=lastId(),regular=known&&previousBoundary?.kind==="regular"&&previousBoundary.id===prior&&whitespaceOnly(previousBoundary.end,index),list=known&&previousList&&previousList.id===prior&&whitespaceOnly(previousList.end,index)&&listBoundaryGap!==undefined&&staticSource?.list;
            const enter=regular?literalPitch(prior!,normalPitch!+spacing!.prePt,"literal-section-entry"):list?literalPitch(prior!,staticSource!.normalBaselinePt!+listBoundaryGap!+spacing!.prePt,"literal-list-section-entry"):undefined;
            const color=known?staticSource?.ink?.colors.get(spacing!.ruleColorName):undefined;
            const headingStyle=uniformSource(runs),literalHeading=value(headingArg);
            const inlineProved=!!inlinePredecessor&&known&&!!color&&!!headingStyle.color&&headingStyle.font===staticSource?.mainFont&&headingStyle.size===size?.size&&headingStyle.weight===700&&!headingStyle.italic&&
              literalHeading.trim()===literalHeading&&!/[\\{}$%~\r\n]/u.test(literalHeading)&&literalHeading===runs.map(r=>r.text).join("").trim()&&
              normalPitch!+spacing!.ruleBeforePt-spacing!.ruleWidthPt/2+spacing!.prePt>=0&&normalPitch!+spacing!.ruleBeforePt-spacing!.ruleWidthPt/2+spacing!.prePt<=24;
            // In horizontal mode the literal vspace is deferred to the end
            // of the current line, hence it belongs below the shared baseline
            // rather than before the heading. Keep the independent rule and
            // subsequent section exit evidence in physical points.
            const deferred=inlineProved?spacing!.prePt:0;
            const ruleDistance=known?normalPitch!+spacing!.ruleBeforePt-spacing!.ruleWidthPt/2+deferred:undefined;
            const divider=color&&ruleDistance!==undefined&&ruleDistance>=0&&ruleDistance<=24?{color,widthPt:spacing!.ruleWidthPt,baselineDistancePt:Math.round(ruleDistance*10000)/10000}:undefined;
            const exitPitch=known?2*normalPitch!+spacing!.ruleBeforePt+spacing!.ruleAfterPt+deferred:undefined;
            // Standard article discards a non-star vertical skip before
            // the first box on a literal new page. Only an independently
            // recognized wrapper immediately following that exact parser
            // event, with unchanged top-level literal glyphs, may claim
            // that normal page-top baseline.
            const pageEvent=flowEvents.at(-1),pageHeading=known&&!inlineProved&&staticSource?.topSkipPt!==undefined&&staticSource.untracked&&
              pageEvent?.kind==="page"&&pageEvent.file===file&&pageEvent.row===expandedNodes&&
              literalWhitespaceOnly(pageEvent.offset+"\\newpage".length,index)&&
              depth===0&&!raw&&!math&&!option&&command.name===cmd&&!environmentStack.length&&
              headingStyle.font===staticSource.mainFont&&headingStyle.size===size?.size&&headingStyle.weight===700&&!headingStyle.italic&&
              literalHeading.trim()===literalHeading&&!/[\\{}$%~\r\n]/u.test(literalHeading)&&literalHeading===runs.map(r=>r.text).join("").trim()&&
              runs.every(r=>!r.href&&!r.italic&&r.sizePt===undefined&&r.spacePt===undefined);
            const pageTop=pageHeading?{distancePt:staticSource!.topSkipPt!,basis:"literal-article-page-heading" as const}:undefined;
            emit("section",runs,undefined,{...(enter?{baselinePitch:enter}:{}),...(divider?{divider}:{}),...(pageTop?{topSkip:pageTop}:{}),...(inlineProved?{inlineAfterSourceId:inlinePredecessor}:{})});
            previousBoundary=known&&lastId()&&exitPitch!==undefined&&exitPitch>0&&exitPitch<=120?{id:lastId()!,end:i,kind:"section",exitPitchPt:exitPitch}:undefined;
            runs=[];continue;
          }
          parseArg(requireArg(),{...marks,bold:true});const title=runs;runs=[];
          parseArg(requireArg(),{...marks,italic:true});const dateRuns=runs,dates=dateRuns.map(r=>r.text).join("").trim();runs=[];
          const dateProof=uniformSource(dateRuns);
          // Only literal dates with a distinct complete standalone year/range.
          // Other text remains visible in a normal paragraph.
          const isDate=/^(?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}(?:\s*[-–—]\s*(?:(?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2}|Present|Current|Now))?$/iu.test(dates);
          if(isDate&&title.some(r=>r.text.trim())&&!dateRuns.some(r=>r.href)){
            const titleProof=uniformSource(title);
            const base=titleProof.size!==undefined&&titleProof.size===staticSource?.baseSize&&titleProof.size===dateProof.size&&titleProof.lineHeight!==undefined&&
              !environmentStack.some(scope=>/^(itemize|enumerate|description)$/.test(scope.name));
            const boundary=base&&listBoundaryGap!==undefined&&staticSource?.list&&previousList&&lastId()===previousList.id&&whitespaceOnly(previousList.end,index)?
              {spaceBefore:listBoundaryGap!,gapBasis:"literal-list-boundary" as const,previousSourceId:previousList.id}:{};
            const listExit="previousSourceId" in boundary&&base&&staticSource?.normalBaselinePt!==undefined&&staticSource.list?literalPitch(boundary.previousSourceId!,staticSource.normalBaselinePt+listBoundaryGap!,"literal-list-role-entry"):undefined;
            const prior=lastId(),from=base&&previousBoundary&&prior===previousBoundary.id&&whitespaceOnly(previousBoundary.end,index)&&normalPitch!==undefined?literalPitch(previousBoundary.id,previousBoundary.kind==="section"?(previousBoundary.exitPitchPt??NaN):normalPitch,previousBoundary.kind==="section"?"literal-section-exit":"literal-paragraph"):undefined;
            emit("role",title,{dates},{...boundary,...(listExit||from?{baselinePitch:listExit??from}:{}),date:{...(dateProof.font?{font:dateProof.font}:{}),...(dateProof.size?{size:dateProof.size}:{}),...(dateProof.color?{color:dateProof.color}:{}),italic:true}});
            previousRole=base&&lastId()?{end:i,id:lastId()!}:undefined;
            previousBoundary=base&&lastId()?{end:i,id:lastId()!,kind:"regular"}:undefined;
          }else {report(index,"unsupported","Forwarded right cell is not a verified literal date; retained visibly");emit("paragraph",[...title,{text:" "},...dateRuns]);previousRole=undefined;}
          continue;
        }
        if(["ResumeAIFlowPageInset","ResumeAIFlowPanelPageInset","ResumeAIFlowOffsetPanelPageInset"].includes(cmd)){
          const panel=cmd!=="ResumeAIFlowPageInset",offset=cmd==="ResumeAIFlowOffsetPanelPageInset";
          if(!portableInsetMacros.has(cmd)||inline||raw||math||option){
            for(let n=0;n<(offset?9:panel?8:6);n++)if(!arg())break;
            report(index,"missing-content","Unverified reviewed-column right inset cannot be safely recovered");continue;
          }
          flush();const fraction=value(requireArg()),gutter=value(requireArg());
          if(!validPortableFlowDimensions(fraction,gutter))throw Error("Invalid reviewed TeX column geometry");
          if(panel&&!validPortablePanelDimensions(value(requireArg()),value(requireArg())))throw Error("Invalid reviewed TeX panel geometry");
          if(offset&&!validPortablePanelStart(value(requireArg())))throw Error("Invalid reviewed exterior panel offset");
          const bodies=Array.from({length:3},()=>requireArg());
          if(!validPortableRightEndInset(value(requireArg())))throw Error("Invalid reviewed right edge inset");
          for(const body of bodies){parseRange(body.start,body.end,marks,depth+1,false,raw||math);flush();}
          report(index,"unsupported","Reviewed portable columns recovered · right edge inset and source regions require explicit layout review");continue;
        }
        if(cmd==="ResumeAIFlowPanelPage"||cmd==="ResumeAIFlowOffsetPanelPage"){
          const offset=cmd==="ResumeAIFlowOffsetPanelPage";
          if(!(offset?portableOffsetPanel:portablePanel)||inline){
            for(let n=0;n<(offset?8:7);n++)if(!arg())break;
            report(index,"missing-content","Unverified reviewed-panel command cannot be safely recovered");
            continue;
          }
          flush();const fraction=value(requireArg()),gutter=value(requireArg()),color=value(requireArg()),padding=value(requireArg());
          if(!validPortableFlowDimensions(fraction,gutter)||!validPortablePanelDimensions(color,padding))throw Error("Invalid reviewed TeX panel geometry");
          if(offset&&!validPortablePanelStart(value(requireArg())))throw Error("Invalid reviewed exterior panel offset");
          for(let part=0;part<3;part++){
            const body=requireArg();parseRange(body.start,body.end,marks,depth+1,false,raw||math);flush();
          }
          report(index,"unsupported","Reviewed portable panel content recovered · source regions and color require explicit layout review");
          continue;
        }
        if(cmd==="ResumeAILeadGapPair"){
          if(!recognizedLeadBaselineGap||!portableFlow||inline||raw||math||option){
            for(let n=0;n<5;n++)if(!arg())break;
            report(index,"missing-content","Unverified reviewed native lead gap cannot be safely recovered");continue;
          }
          flush();const pitch=value(requireArg()),ordinary=value(requireArg()),before=value(requireArg());
          if(!validPortableLeadBaselineGap(pitch,ordinary,before))throw Error("Invalid reviewed native lead gap");
          for(let part=0;part<2;part++){
            const body=requireArg();parseRange(body.start,body.end,marks,depth+1,false,raw||math);flush();
          }
          report(index,"unsupported","Reviewed native lead rows recovered · physical baseline spacing requires review");continue;
        }
        if(cmd==="ResumeAIFlowTop"){
          if(!portableTop||inline){for(let n=0;n<4;n++)if(!arg())break;report(index,"missing-content","Unverified reviewed-page margin command cannot be safely recovered");continue;}
          flush();const dimensions=Array.from({length:4},()=>value(requireArg()));
          if(!validPortableTopInsets(dimensions))throw Error("Invalid reviewed TeX page inset");
          report(index,"unsupported","Reviewed physical page margins require explicit layout review");continue;
        }
        if(cmd==="ResumeAIFlowPage"&&(!portableFlow||inline)){
          for(let n=0;n<5;n++)if(!arg())break;
          report(index,"missing-content","Unverified reviewed-flow command cannot be safely recovered");
          continue;
        }
        if(!inline&&portableFlow&&cmd==="ResumeAIFlowPage"){
          flush();const fraction=value(requireArg()),gutter=value(requireArg());
          if(!validPortableFlowDimensions(fraction,gutter))throw Error("Invalid reviewed TeX column geometry");
          for(let part=0;part<3;part++){
            const body=requireArg();parseRange(body.start,body.end,marks,depth+1,false,raw||math);flush();
          }
          report(index,"unsupported","Reviewed portable column content recovered · source regions require explicit layout review");
          continue;
        }
        if(!inline&&dialect.has(cmd as DialectName)){
          const semantic=knownDialect[cmd as DialectName];
          flush();
          parseArg(requireArg());
          const title=runs;runs=[];
          let dates:string|undefined;
          if(semantic.type==="role"||semantic.type==="experience"){
            parseArg(requireArg());
            dates=runs.map(r=>r.text).join("").trim()||undefined;
            if(runs.some(r=>r.href)){
              report(index,"unsupported","Linked date retained in the row text; review date association");
              runs=[...title,{text:" "},...runs];dates=undefined;
            }else runs=title;
          } else runs=title;
          if(dates&&!runs.some(r=>r.text.trim()))throw Error("Resume AI semantic date has no title");
          emit(semantic.type,runs,{...(cmd==="ResumeAIExperienceSection"?{kind:"experience" as const}:{}),...(dates?{dates}:{})});
          runs=[];continue;
        }
        if(cmd==="maketitle"&&!inline){
          flush();
          if(!titleFields.length)report(index,"unsupported","Title fields could not be recovered");
          for(const field of titleFields){parseArg(field.span);emit(field.kind,runs);runs=[];}
          continue;
        }
        if(/^(section|subsection|paragraph)$/.test(cmd)&&!inline){
          // Kernel @startsection starts with \par. Only the prior explicit
          // row and unchanged plain paragraph earn a measured pitch.
          flush(command.name===cmd&&!option?implicitOrdinaryEnd(index,depth,inline,raw,math):undefined);
          const g=requireArg();
          parseArg(g);
          emit(cmd==="subsection"?"subtitle":"section",runs);runs=[];continue;
        }
        if(cmd==="par"||cmd==="vspace"||cmd==="hspace"||cmd==="setlength"||cmd==="addtolength"||/^(smallskip|medskip|bigskip|newline|linebreak)$/.test(cmd))
          for(const scope of environmentStack)if(scope.name==="itemize")scope.listProof=false;
        if(cmd==="item"||cmd==="par"||cmd==="textbullet"||cmd==="\\"||cmd==="newline"||cmd==="linebreak"||cmd==="newpage"||cmd==="clearpage"){
          if(cmd==="textbullet"){const empty=group(source,i,end);if(empty&&empty.start===empty.end)i=empty.next;}
          if(inline)put(" ",marks);
          else {flush(cmd==="par"?i:undefined,cmd==="par"?{index,depth,marks}:undefined,false,cmd==="par"&&command.name===cmd&&!option&&depth===0&&!raw&&!math,cmd==="item"&&command.name===cmd&&!option&&depth===0&&!raw&&!math?index:undefined);if(cmd!=="par")previousBoundary=undefined;if(cmd==="item"||cmd==="textbullet"){kind="bullet";const scope=environmentStack.at(-1);if(scope?.name==="itemize"){scope.items=(scope.items??0)+1;scope.markerColor=cmd==="item"?marks.sourceColor:undefined;if(option)scope.listProof=false;
              if(scope.items===1){scope.firstBoundary=scope.beginOffset!==undefined&&whitespaceOnly(scope.beginOffset,index);if(cmd!=="item"||scope.beginOffset===undefined||!literalWhitespaceOnly(scope.beginOffset,index))scope.entranceParagraph=undefined;}}if(option)parseArg(option);if(cmd==="item"&&command.name===cmd&&!option&&depth===0&&!raw&&!math&&scope?.name==="itemize"&&scope.listProof)literalItemStart=i;}}
          if(cmd==="newpage"&&command.name===cmd&&!option&&depth===0&&!inline&&!raw&&!math&&!environmentStack.length)flowEvents.push({kind:"page",file,offset:index,row:expandedNodes});
          if(cmd==="newpage"||cmd==="clearpage")report(index,"unsupported","Explicit page break requires layout review");
          continue;
        }
        if(cmd==="begin"||cmd==="end"){
          const g=requireArg(),environment=value(g);
          if (/^(verbatim\*?|lstlisting|minted)$/.test(environment)) {
            report(index,"missing-content","Verbatim TeX environment cannot be safely recovered: "+environment);
            if(cmd==="begin"){
              const closing="\\end{"+environment+"}",close=source.indexOf(closing,i);
              if(close<0||close>=end)throw Error("Unclosed verbatim TeX environment");
              put(source.slice(i,close),marks);i=close+closing.length;
            }
            continue;
          }
          const ending=cmd==="end"&&environment==="itemize"&&environmentStack.at(-1)?.name==="itemize"?environmentStack.at(-1):undefined;
          let entranceParagraph:string|undefined;
          const endingBullet=ending&&kind==="bullet"&&runs.some(r=>r.text.trim())&&ending.listProof&&uniformSource(runs).size===staticSource?.baseSize;
          if(!inline){
            // Kernel @trivlist ends an ordinary horizontal paragraph with
            // unskip/par. Local list options and nonstandard scopes decline.
            const ordinaryList=command.name==="begin"&&environment==="itemize"&&!option&&!group(source,i,end,"[","]")&&!!staticSource?.list;
            const priorPitchEnd=ordinaryList?implicitOrdinaryEnd(index,depth,inline,raw,math):undefined;
            // The standard list itself can close an initial ordinary body
            // even when there was no preceding row whose pitch was known.
            // Don't infer an unrelated earlier pitch from that boundary.
            const bodyEnd=ordinaryList&&standardMinipageZero&&depth===0&&!raw&&!math&&kind==="paragraph"&&environmentStack.every(s=>s.name==="minipage")&&minipageScope()!==false&&literalBodyAt(index)?index:undefined;
            if(priorPitchEnd===undefined&&bodyEnd!==undefined)previousBoundary=undefined;
            flush(priorPitchEnd??bodyEnd,undefined,false,false,ending&&command.name==="end"&&!option&&depth===0&&!raw&&!math?index:undefined);
            if(ordinaryList&&standardMinipageZero&&depth===0&&!raw&&!math&&minipageScope()!==false&&environmentStack.every(s=>s.name==="minipage")&&previousBoundary?.ordinaryBody&&previousBoundary.id===lastId()&&literalWhitespaceOnly(previousBoundary.end,index))entranceParagraph=previousBoundary.id;
            previousBoundary=undefined;
          }
          if(endingBullet&&lastId())previousList={end:i,id:lastId()!};
          const listOption=cmd==="begin"&&/^(itemize|enumerate|description)$/.test(environment)?group(source,i,end,"[","]"):undefined;
          if(listOption){i=listOption.next;layoutNotice(index);}
          if(cmd==="begin"&&environmentStack.some(scope=>scope.name==="itemize"))
            for(const scope of environmentStack)if(scope.name==="itemize")scope.listProof=false;
          if(cmd==="begin")environmentStack.push({name:environment,index,
            ...(environment==="itemize"?{listProof:!option&&!listOption&&!environmentStack.some(s=>s.name==="itemize"||s.name==="enumerate"),
              items:0,beginOffset:i,markerColor:marks.sourceColor,entranceParagraph,entranceRole:previousRole&&lastId()===previousRole.id&&whitespaceOnly(previousRole.end,index)?previousRole.id:undefined}:{})});
          else if(environmentStack.at(-1)?.name===environment)environmentStack.pop();
          else report(index,"missing-content","Unmatched TeX environment closing: "+environment);
          if(/^(math|displaymath|equation\*?|align\*?|gather\*?|multline\*?|array)$/.test(environment))math=cmd==="begin";
          if(!environments.has(environment))report(index,"unsupported","Unsupported TeX environment: "+environment+" · body parsed as text");
          if(cmd==="begin"){
            // Placement belongs to these environment signatures, not visible
            // text. Minipage allows position, height and inner position before
            // the required width. For tabular* / tabularx the width comes
            // first and the optional placement precedes the column spec.
            const placements=(max:number)=>{
              for(let j=0;j<max;j++){
                const placement=group(source,i,end,"[","]");
                if(!placement)break;
                i=placement.next;
              }
            };
            if(environment==="minipage"){
              const placement=group(source,i,end,"[","]");let count=0,position="";
              if(placement){position=value(placement).trim();i=placement.next;count++;}
              for(let j=0;j<2;j++){const next=group(source,i,end,"[","]");if(!next)break;i=next.next;count++;}
              const width=value(requireArg()).trim();
              const scope=environmentStack.at(-1);
              if(scope?.name==="minipage")scope.minipageZero=standardMinipageZero&&count===1&&position==="t"&&/^0?\.\d{1,5}\s*\\linewidth$/.test(width)&&Number.parseFloat(width)>0&&Number.parseFloat(width)<=1;
              if(depth===0&&!inline&&environmentStack.length===1){
                const skip=previousColumnSkip&&previousColumnSkip.id===lastId()&&/^\s*\\noindent[ \t]*$/.test(original.slice(previousColumnSkip.end,index))?previousColumnSkip.skipPt:undefined;
                flowEvents.push({kind:"begin",file,offset:index,row:expandedNodes,width,placement:count===1?position:"",...(skip===undefined?{}:{entranceSkipPt:skip})});
                previousColumnSkip=undefined;
              }
            }
            else if(environment==="tabular"||environment==="array"){placements(1);requireArg();}
            else if(environment==="tabular*"||environment==="tabularx"){requireArg();placements(1);requireArg();}
            else if(environment==="multicols")requireArg();
          }else if(environment==="minipage"&&depth===0&&!inline&&!environmentStack.length)flowEvents.push({kind:"end",file,offset:i,row:expandedNodes});
          continue;
        }
        if(cmd==="fontspec"||cmd==="setmainfont"||cmd==="setsansfont"||cmd==="setmonofont"){
          const g=requireArg();font(index,value(g).trim(),option?value(option):undefined);
          marks.sourceFont=cmd==="fontspec"&&!option&&staticSource?.literalInline?literalSourceFont(value(g).trim()):undefined;
          if(!marks.sourceFont)layoutNotice(index);else previousBoundary=undefined;continue;
        }
        if(cmd==="hfill"||cmd==="quad"||cmd==="qquad"){
          // Literal standard article quad is one/two current font em.
          const em=marks.sourceSize,advance=em===undefined?undefined:Math.round(em*(cmd==="qquad"?2:1)*10000)/10000;
          if(cmd!=="hfill"&&literalQuadSafe&&staticSource?.ink&&marks.sourceFont&&!raw&&!math&&!marks.href&&!option&&advance!==undefined&&advance>=1&&advance<=120&&runs.at(-1)?.text.trim()&&!runs.at(-1)?.text.endsWith(" ")){
            runs.push({text:" ",spacePt:advance});
            const delimiter=/^[ \t\r]*(?:\n[ \t\r]*)?(?!\n)/u.exec(source.slice(i,end))?.[0]??"";
            if(!delimiter.includes("\n")||source[i+delimiter.length]!=="\n")i+=delimiter.length;
          }else{layoutNotice(index);put(" ",marks);}
          continue;
        }
        if(cmd==="fontseries"||cmd==="fontshape"){
          marks.sourceFont=undefined;
          const setting=value(requireArg());
          if(cmd==="fontseries"){if(/^(b|bx)$/.test(setting))marks.bold=true;else if(setting==="m")delete marks.bold;}
          if(cmd==="fontshape"){if(/^(it|sl)$/.test(setting))marks.italic=true;else if(setting==="n")delete marks.italic;}
          continue;
        }
        if(cmd==="colorbox"||cmd==="fcolorbox"){
          layoutNotice(index);
          // Color names describe a layout decoration rather than words to
          // keep. The content can contain a minipage, lists or paragraphs,
          // so preserve the current block context instead of flattening it.
          requireArg();
          if(cmd==="fcolorbox")requireArg();
          const content=requireArg();
          parseRange(content.start,content.end,marks,depth+1,inline,raw||math);
          continue;
        }
        // Only the explicit literal HTML form has a verified static ink.
        // Never interpret named, dynamic or arbitrary macro colors.
        if(cmd==="textcolor"&&option&&value(option)==="HTML"){
          const ink=value(requireArg()),content=requireArg();
          if(/^[0-9a-f]{6}$/iu.test(ink)&&!declaredMacroNames.has(cmd)&&!dynamicallyDefinedMacros.has(cmd))parseArg(content,{...marks,color:"#"+ink.toLowerCase()});
          else { layoutNotice(index);const local={...marks,sourceColor:undefined};delete local.color;parseArg(content,local); }
          continue;
        }
        if((cmd==="color"||cmd==="textcolor")&&!option){
          const name=value(requireArg()).trim(),color=!declaredMacroNames.has(cmd)&&!dynamicallyDefinedMacros.has(cmd)?staticSource?.ink?.colors.get(name):undefined;
          if(!color)layoutNotice(index);
          if(cmd==="color"){marks.sourceColor=color;delete marks.color;while(i<end&&/[ \t]/u.test(source[i]))i++;}
          else {const local={...marks,sourceColor:color};delete local.color;parseArg(requireArg(),local);}
          continue;
        }
        if(cmd==="normalcolor"){
          marks.sourceColor=staticSource?.ink?.defaultColor;delete marks.color;if(!marks.sourceColor)layoutNotice(index);continue;
        }
        if(cmd==="vspace"&&standardMinipageZero&&command.name==="vspace"&&!option&&!raw&&!math&&!inline&&depth===0&&!environmentStack.length&&minipageScope()===undefined){
          const before=previousBoundary,gap=requireArg(),rawValue=value(gap).trim(),m=/^([0-9]{1,3}(?:\.[0-9]{1,5})?)\s*(pt|bp|mm)$/.exec(rawValue);
          const lineStart=original.lastIndexOf("\n",index-1)+1,lineEnd=original.indexOf("\n",i);
          if(before?.kind==="regular"&&before.id===lastId()&&original.slice(0,before.end).endsWith("\\par")&&literalWhitespaceOnly(before.end,index)&&
             literalWhitespaceOnly(lineStart,index)&&lineEnd>=0&&literalWhitespaceOnly(i,lineEnd)&&m){
            const skipPt=Math.round(Number(m[1])*({pt:72/72.27,bp:1,mm:72/25.4}[m[2] as "pt"|"bp"|"mm"])*10000)/10000;
            if(skipPt>0&&skipPt<=24)previousColumnSkip={id:before.id,end:i,skipPt};
          }
          layoutNotice(index);continue;
        }
        if(cmd==="fontsize"){
          const a=requireArg(),b=requireArg();
          const selection=/^\s*\\selectfont(?![A-Za-z])/.exec(source.slice(i,end));
          const size=!option&&selection&&staticSource?.literalInline&&/^[0-9]{1,3}(?:\.[0-9]{1,5})?\s*(?:pt|bp|mm|cm|in)$/.test(value(b).trim())?literalSourceSize(value(a)):undefined;
          marks.sourceSize=size;marks.sourceLeading=undefined;previousBoundary=undefined;
          if(size!==undefined&&selection)i+=selection[0].length;
          else layoutNotice(index);
          continue;
        }
        if(Object.hasOwn(layoutArguments,cmd)){
          layoutNotice(index);
          for(let n=0;n<layoutArguments[cmd];n++)requireArg();
          if(cmd==="textcolor")parseArg(arg());
          continue;
        }
        if(layoutWords.has(cmd)){
          const observed=staticSource?.size(cmd);
          if(observed){marks.sourceSize=observed.size;marks.sourceLeading=observed.lineHeight;}else {previousBoundary=undefined;if(/^(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)$/.test(cmd)){marks.sourceSize=undefined;marks.sourceLeading=undefined;}}
          while(i<end&&/[ \t]/.test(source[i]))i++;continue;}
        if(cmd==="rule"&&option){
          // Bounded zero-width font-metric edge of the portable writer. Its
          // dimensions are pure layout, not imported content or executed TeX.
          const width=group(source,i,end),height=width&&group(source,width.next,end);
          if(/^-(?:[0-9]+(?:\.[0-9]+)?)bp$/u.test(value(option))&&width&&value(width)==="0bp"&&
            height&&/^[0-9]+(?:\.[0-9]+)?bp$/u.test(value(height))){
            i=height.next;layoutNotice(index);continue;
          }
        }
        if(cmd==="hrule"){
          const height=/^\s+height\s+([0-9]+(?:\.[0-9]+)?)bp(?=\s|\}|$)/u.exec(source.slice(i,end));
          if(height&&Number(height[1])>=.25&&Number(height[1])<=3)i+=height[0].length;
          layoutNotice(index);continue;
        }
        if(declaredFontSwitches.has(cmd)){marks.sourceFont=staticSource?.switches.get(cmd);layoutNotice(index);continue;}
        if(/^(hline|strut|vfill|phantomsection|nopagebreak|nointerlineskip)$/.test(cmd)){
          layoutNotice(index);continue;
        }
        previousBoundary=undefined;
        const dynamic = /^(?:verb\*?|if[a-zA-Z]*|else|fi|directlua|luaexec|csname|expandafter|edef|xdef|catcode|scantokens|loop|newcommand|renewcommand|providecommand|def|let)$/.test(command.name);
        // Preserve visible arguments without interpreting user-defined macros.
        // A command with no literal argument can inject content inaccessible
        // to this static parser; block staging instead of silently dropping it.
        let argumentCount=0;
        for(let n=0;n<8;n++){const g=arg();if(!g)break;argumentCount++;if(n)put(" ",marks);parseArg(g,marks,raw||math||declaredProseMacros.get(cmd)!==true);}
        report(index,dynamic||!argumentCount?"missing-content":"unsupported",
          dynamic?"Dynamic TeX command cannot be safely recovered: "+command.name:
          "Unsupported TeX command: "+command.name+(argumentCount?" · literal arguments retained; generated text not recovered":" · no recoverable literal content"));
      }
    }
    if(!conventionalDashes&&/--/.test(source.slice(offset,limit))) {
      report(offset,"unsupported","Explicit font mapping changes · dash sequences retained literally; review typography");
    }
    parseRange(offset,limit,sourceMarks(),0);
    for(const unclosed of environmentStack)report(unclosed.index,"missing-content","Unclosed TeX environment: "+unclosed.name);
    const closed=environmentStack.length===0;
    flush(continuousInput&&closed&&source.endsWith("\n")?limit:undefined);
    active.delete(file);
    return continuousInput&&closed?carryAt(limit):undefined;
  }
  visit(entry, true);
  const declaredPaper=!paperAmbiguous&&supportedClassCount===1&&paperHints.size===1?[...paperHints][0]:undefined;
  const paperWarning=(!declaredPaper&&(paperHints.size>0||paperAmbiguous))
    ?"TeX paper declaration is unsupported or conflicting; keep the current paper until reviewed.":undefined;
  const sourceFlow=issues.some(issue=>issue.kind==="missing-content")?undefined:proveTexSourceFlow(flowEvents,sources,[...reachableDeclarations.values()],expandedNodes,declaredPaper,staticSource?.margins,standardMinipageZero?staticSource:undefined,literalInputSites,file=>files.has(file)?decoder.decode(files.get(file)!):undefined);
  return { entries, entry, nodes, issues, declaredPaper, paperWarning, sourceTypography, sourceFlow, sourceDesign:staticSource?{font:staticSource.declaredFont??staticSource.mainFont,size:staticSource.declaredSize??staticSource.baseSize,...(declaredPaper?(staticSource.declaredMargins??staticSource.margins):{}),...(staticSource.ink?.linkColor&&staticSource.ink.underlineLinks===false?{linkStyle:{color:staticSource.ink.linkColor,underlineLinks:false as const}}:{})}:undefined };
}

/** Read a bounded UTF-8 ZIP in memory. Only stored/deflated regular files. */
export async function readTexZip(bytes: Uint8Array, signal?: AbortSignal): Promise<Map<string, Uint8Array>> {
  signal?.throwIfAborted();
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
  const metadata: { path: string; offset: number; header: number; recordEnd: number; compressed: number; size: number; method: number; crc: number }[] = [];
  let total = 0;
  let cursor = central;
  for (let i = 0; i < count; i++) {
    signal?.throwIfAborted();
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
    const localNameLength = u16(header + 26);
    const offset = header + 30 + localNameLength + u16(header + 28);
    const payloadEnd = offset + compressed;
    if (seen.has(texPathKey(path)) || (dir ? mode === 0x8000 : mode === 0x4000) ||
        payloadEnd > central || localNameLength !== length ||
        decoder.decode(bytes.subarray(header + 30, header + 30 + localNameLength)) !== name ||
        (dir && size !== 0) || (method === 0 && compressed !== size)) return invalid();
    let recordEnd = payloadEnd;
    // When data-descriptor flags are absent, all local header fields must
    // agree with the central directory. Otherwise validate the trailing
    // descriptor, which is part of the occupied range (ZIP32 only).
    if (!(flags & 8)) {
      if (u32(header+14)!==crc || u32(header+18)!==compressed || u32(header+22)!==size) return invalid();
    } else {
      if ((u32(header+14)!==0 && u32(header+14)!==crc) ||
          (u32(header+18)!==0 && u32(header+18)!==compressed) ||
          (u32(header+22)!==0 && u32(header+22)!==size)) return invalid();
      const signed = payloadEnd+16<=central && u32(payloadEnd)===0x08074b50 &&
        u32(payloadEnd+4)===crc && u32(payloadEnd+8)===compressed && u32(payloadEnd+12)===size;
      const unsigned = payloadEnd+12<=central && u32(payloadEnd)===crc &&
        u32(payloadEnd+4)===compressed && u32(payloadEnd+8)===size;
      if(!signed&&!unsigned)return invalid();
      recordEnd += signed?16:12;
    }
    seen.add(texPathKey(path));
    total += size;
    if (total > LIMIT || size > Math.max(1024 * 1024, compressed * 200)) return invalid();
    metadata.push({ path: name, offset, header, recordEnd, compressed, size, method, crc });
    cursor += 46 + length + extra + comment;
  }
  if (cursor !== end) return invalid();
  metadata.sort((a, b) => a.header - b.header);
  const regularPaths = new Set(metadata.filter(item=>!item.path.endsWith("/")).map(item=>texPathKey(item.path)));
  for (let i = 0; i < metadata.length; i++) {
    if (i && metadata[i - 1].recordEnd > metadata[i].header) return invalid();
    const components = metadata[i].path.replace(/\/$/,"").split("/");
    for(let j=1;j<components.length;j++){
      if(regularPaths.has(texPathKey(components.slice(0,j).join("/"))))return invalid();
    }
  }
  const files = new Map<string, Uint8Array>();
  for (const item of metadata) {
    signal?.throwIfAborted();
    if (item.path.endsWith("/")) continue;
    const packed = bytes.slice(item.offset, item.offset + item.compressed);
    let data = packed;
    if (item.method === 8) {
      const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      data = new Uint8Array(item.size);
      let written = 0;
      try {
        for (;;) {
          signal?.throwIfAborted();
          const result = await reader.read();
          signal?.throwIfAborted();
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
