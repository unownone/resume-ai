import type { InlineMark, ResumeNode, RichTextRun } from "./types.ts";

type Marks = Omit<RichTextRun, "text">;
interface Frame { runs: RichTextRun[]; symbol: string; length: number }
const markKeys: readonly InlineMark[] = ["bold", "italic", "underline", "strike"];
const allowedRunKeys = new Set(["text", "href", "color", "sizePt", "spacePt", ...markKeys]);
const escapes = new Set(["\\", "*", "_", "~", "+", "[", "]", "(", ")", " ", "<", ">"]);
const allowedProtocol = /^(https?:\/\/|mailto:|tel:)/i;
const forbiddenUrlChars = /[\s\u0000-\u001f\u007f-\u009f\\<>"']/u;

export function safeHref(input: unknown): string | null {
  if (typeof input !== "string" || !input || input.length > 2048 ||
      !allowedProtocol.test(input) || forbiddenUrlChars.test(input) ||
      /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(input)) return null;
  try {
    const url = new URL(input);
    if (url.username || url.password) return null;
    if (url.protocol === "http:" || url.protocol === "https:")
      return url.hostname ? input : null;
    if (url.protocol === "mailto:") return url.pathname ? input : null;
    if (url.protocol === "tel:") return /\d/.test(url.pathname) ? input : null;
  } catch {
    return null;
  }
  return null;
}

export const safeInlineColor = (input: unknown): string | undefined => typeof input==="string"&&/^#[0-9a-f]{6}$/iu.test(input)?input.toLowerCase():undefined;

export const safeInlineSize=(input:unknown):number|undefined=>typeof input==="number"&&Number.isFinite(input)&&input>=6&&input<=60?input:undefined;

export const safeInlineSpace=(input:unknown):number|undefined=>typeof input==="number"&&Number.isFinite(input)&&input>=1&&input<=120?input:undefined;

/** Fixed linked whitespace is part of a contiguous visible safe label. */
export function hasLinkedInlineSpaceContext(runs:readonly Pick<RichTextRun,"text"|"href"|"spacePt">[],index:number):boolean{
  const run=runs[index],before=runs[index-1],after=runs[index+1];
  if(run?.spacePt===undefined||run.href===undefined)return true;
  return run.text===" "&&safeHref(run.href)===run.href&&before?.href===run.href&&after?.href===run.href&&/\S$/u.test(before.text)&&/^\S/u.test(after.text);
}
function normalizeFixedSpaceContexts(runs:RichTextRun[]):RichTextRun[]{
  return runs.map((r,i)=>{
    if(hasLinkedInlineSpaceContext(runs,i))return r;
    const {spacePt,...plain}=r;
    const hasLabel=(runs[i-1]?.href===r.href&&runs[i-1]?.text.trim())||(runs[i+1]?.href===r.href&&runs[i+1]?.text.trim());
    return hasLabel?plain:{text:r.text};
  });
}
function sameStyle(a: RichTextRun, b: RichTextRun) {
  return a.spacePt===undefined&&b.spacePt===undefined&&a.href === b.href && a.color === b.color && a.sizePt===b.sizePt && markKeys.every((key) => a[key] === b[key]);
}

function pushRun(runs: RichTextRun[], text: string, marks: Marks) {
  if (!text) return;
  const next: RichTextRun = { text, ...marks };
  const previous = runs.at(-1);
  if (previous && sameStyle(previous, next)) previous.text += text;
  else runs.push(next);
}

export function validateRichText(runs: unknown, text: unknown): RichTextRun[] {
  if (!Array.isArray(runs) || runs.length > 4096 ||
      typeof text !== "string" || text.length > 20000)
    throw new TypeError("Invalid resume rich text");
  const result: RichTextRun[] = [];
  for (const value of runs as readonly unknown[]) {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new TypeError("Invalid resume inline run");
    const run = value as Record<string, unknown>;
    if (
        typeof run.text !== "string" || !run.text.length || run.text.length > 20000 ||
        Object.keys(run).some((key) => !allowedRunKeys.has(key)))
      throw new TypeError("Invalid resume inline run");
    const marks: Marks = {};
    for (const key of markKeys) {
      if (!(key in run)) continue;
      if (typeof run[key] !== "boolean") throw new TypeError("Invalid resume inline mark");
      if (run[key]) marks[key] = true;
    }
    if ("color" in run) {
      const color=safeInlineColor(run.color);
      if(!color)throw new TypeError("Invalid resume inline color");
      marks.color=color;
    }
    if("sizePt" in run){const sizePt=safeInlineSize(run.sizePt);if(sizePt===undefined)throw new TypeError("Invalid resume inline size");marks.sizePt=sizePt;}
    if ("spacePt" in run) {
      const spacePt=safeInlineSpace(run.spacePt);
      if(spacePt===undefined||run.text!==" "||marks.color||marks.sizePt!==undefined||markKeys.some(key=>marks[key]))throw new TypeError("Invalid resume inline space");
      marks.spacePt=spacePt;
    }
    if ("href" in run) {
      const href = safeHref(run.href);
      if (!href) throw new TypeError("Unsafe resume link");
      marks.href = href;
    }
    pushRun(result, run.text, marks);
  }
  if(result.some((_,i)=>!hasLinkedInlineSpaceContext(result,i)))throw new TypeError("Invalid linked inline space context");
  if (result.map((run) => run.text).join("") !== text)
    throw new TypeError("Rich text does not match the plain resume text");
  return result;
}

function unescape(source: string) {
  return source.replace(/\\([\\*_~+\[\]() <>])/gu, "$1");
}

function matchingPairs(source: string) {
  const brackets: number[] = [];
  const parens: number[] = [];
  const pairs = new Map<number, number>();
  for (let i = 0; i < source.length; i++) {
    switch (source[i]) {
      case "\\": i++; break;
      case "[": brackets.push(i); break;
      case "(": parens.push(i); break;
      case "]": if (brackets.length) pairs.set(brackets.pop()!, i); break;
      case ")": if (parens.length) pairs.set(parens.pop()!, i); break;
    }
  }
  return pairs;
}

function markFor(symbol: string, length: number): InlineMark {
  if (symbol === "~") return "strike";
  if (symbol === "+") return "underline";
  return length === 2 ? "bold" : "italic";
}

// A bounded inline subset, not a general Markdown/HTML renderer. Unmatched
// markup and unsupported forms remain visible; no raw HTML is ever interpreted.
export function parseInlineMarkdown(input: unknown): RichTextRun[] {
  const source = typeof input === "string" ? input : "";
  if (source.length > 20000) return [{ text: source }];
  const pairs = matchingPairs(source);
  function parse(start: number, end: number, allowLinks: boolean, depth=0): RichTextRun[] {
    const frames: Frame[] = [{ runs: [], symbol: "", length: 0 }];
    const flushFrame = (closed: boolean) => {
      const frame = frames.pop()!;
      const parent = frames.at(-1)!.runs;
      if (!closed) pushRun(parent, frame.symbol.repeat(frame.length), {});
      for (const { text, ...marks } of frame.runs) {
        if (closed&&marks.spacePt===undefined) marks[markFor(frame.symbol, frame.length)] = true;
        pushRun(parent, text, marks);
      }
    };
    for (let i = start; i < end; ) {
      const ch = source[i];
      const current = frames.at(-1)!.runs;
      if (ch === "\\" && i + 1 < end && escapes.has(source[i + 1])) {
        pushRun(current, source[i + 1], {});
        i += 2;
        continue;
      }
      // Explicit editor-only color syntax [label]{#rrggbb}. A bounded
      // recursively parsed label may contain normal marks or a link.
      if(ch==="["&&depth<8){
        const labelEnd=pairs.get(i)??-1;
        const spaceLabel=labelEnd===i+2&&source[i+1]===" "&&source[labelEnd+1]==="{"? /^space:(\d{1,3}(?:\.\d{1,8})?)pt\}/u.exec(source.slice(labelEnd+2,Math.min(end,labelEnd+30))):null;
        const spacePt=spaceLabel?safeInlineSpace(Number(spaceLabel[1])):undefined;
        if(spaceLabel&&spacePt!==undefined&&frames.length===1){pushRun(current," ",{spacePt});i=labelEnd+2+spaceLabel[0].length;continue;}
        const color=labelEnd>i+1&&labelEnd-i<=4096&&labelEnd+10<=end&&source[labelEnd+1]==="{"&&source[labelEnd+9]==="}"&&safeInlineColor(source.slice(labelEnd+2,labelEnd+9));
        const sizeLabel=labelEnd>i+1&&labelEnd-i<=4096&&source[labelEnd+1]==="{"? /^(\d{1,2}(?:\.\d{1,17})?)pt\}/u.exec(source.slice(labelEnd+2,Math.min(end,labelEnd+27))):null;
        const sizePt=sizeLabel?safeInlineSize(Number(sizeLabel[1])):undefined;
        if(sizeLabel&&sizePt!==undefined){
          for(const {text,...marks} of parse(i+1,labelEnd,allowLinks,depth+1))pushRun(current,text,marks.spacePt===undefined?{...marks,sizePt:marks.sizePt??sizePt}:marks);
          i=labelEnd+2+sizeLabel[0].length;continue;
        }
        if(color){
          for(const {text,...marks} of parse(i+1,labelEnd,allowLinks,depth+1))pushRun(current,text,marks.spacePt===undefined?{...marks,color:marks.color??color}:marks);
          i=labelEnd+10;
          continue;
        }
      }
      if (allowLinks && ch === "[") {
        const labelEnd = pairs.get(i) ?? -1;
        if (labelEnd > i + 1 && labelEnd - i <= 4096 && labelEnd + 1 < end && source[labelEnd + 1] === "(") {
          const hrefEnd = pairs.get(labelEnd + 1) ?? -1;
          if (hrefEnd >= 0 && hrefEnd < end && hrefEnd - labelEnd <= 4096) {
            const href = safeHref(unescape(source.slice(labelEnd + 2, hrefEnd)));
            if (href) {
              for (const { text, ...marks } of parse(i + 1, labelEnd, false, depth+1)) {
                pushRun(current, text, { ...marks, href });
              }
              i = hrefEnd + 1;
              continue;
            }
          }
        }
      }
      if ("*_~+".includes(ch)) {
        let j = i + 1;
        while (j < end && source[j] === ch) j++;
        const before = i === start ? "" : source[i - 1];
        const after = j === end ? "" : source[j];
        const insideWord =
          ch === "_" && /[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after);
        let left = j - i;
        const canClose = before && (!/\s/u.test(before) || source[i - 2] === "\\");
        while (!insideWord && canClose && frames.length > 1) {
          const frame = frames.at(-1)!;
          if (frame.symbol !== ch || frame.length > left) break;
          left -= frame.length;
          flushFrame(true);
        }
        const canOpen = !insideWord && after && !/\s/u.test(after);
        while (canOpen && left && frames.length < 9) {
          if ((ch === "~" || ch === "+") && left < 2) break;
          const length = left >= 2 ? 2 : 1;
          frames.push({ symbol: ch, length, runs: [] });
          left -= length;
        }
        if (left) pushRun(frames.at(-1)!.runs, ch.repeat(left), {});
        i = j;
        continue;
      }
      pushRun(current, ch, {});
      i++;
    }
    while (frames.length > 1) flushFrame(false);
    return frames[0].runs;
  }
  return normalizeFixedSpaceContexts(parse(0, source.length, true));
}

export function serializeInlineMarkdown(runs: readonly RichTextRun[]) {
  const units = [];
  for (let i = 0; i < runs.length; ) {
    const href = safeHref(runs[i].href);
    if (!href) {
      units.push(serializeSpan(runs[i++]));
      continue;
    }
    let label = "";
    do label += serializeSpan(runs[i++]);
    while (i < runs.length && safeHref(runs[i].href) === href);
    units.push("[" + label + "](" + href.replace(/[()]/gu, "\\$&") + ")");
  }
  return units.join("");
}

function serializeSpan(run: RichTextRun) {
  if(run.text===" "&&safeInlineSpace(run.spacePt)!==undefined)return "[ ]{space:"+run.spacePt+"pt}";
  let value = run.text.replace(/[\\*_~+\[\]()]/gu, "\\$&");
  if (markKeys.some((key) => run[key])) {
    value = value.replace(/^ +| +$/gu, (spaces) => spaces.replace(/ /gu, "\\ "));
  }
  if (run.underline) value = "++" + value + "++";
  if (run.strike) value = "~~" + value + "~~";
  if (run.bold && run.italic) value = "***" + value + "***";
  else if (run.bold) value = "**" + value + "**";
  else if (run.italic) value = "*" + value + "*";
  const color=safeInlineColor(run.color);
  if(color)value="["+value+"]{"+color+"}";
  const sizePt=safeInlineSize(run.sizePt);
  return sizePt===undefined?value:"["+value+"]{"+sizePt+"pt}";
}

export function richTextForNode(node: Pick<ResumeNode, "text" | "richText"> | null | undefined): RichTextRun[] {
  const text = typeof node?.text === "string" ? node.text : "";
  if (!Array.isArray(node?.richText)) return parseInlineMarkdown(text);
  try {
    return validateRichText(node.richText, text);
  } catch {
    // Legacy invalid stored marks can never become interactive or hide text.
    return text ? [{ text }] : [];
  }
}

export const plainInlineText = (runs: readonly RichTextRun[]) => runs.map((run) => run.text).join("");

export function sliceInlineRuns(runs: readonly RichTextRun[], start: number, end = Infinity): RichTextRun[] {
  const result: RichTextRun[] = [];
  let offset = 0;
  for (const { text, ...rest } of runs) {
    const from = Math.max(0, start - offset);
    const to = Math.min(text.length, end - offset);
    if (from < to) pushRun(result, text.slice(from, to), rest);
    offset += text.length;
    if (offset >= end) break;
  }
  return normalizeFixedSpaceContexts(result);
}
