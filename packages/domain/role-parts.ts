import { sliceInlineRuns } from "./rich-text.ts";
import type { ResumeNodeType, RichTextRun } from "./types.ts";

// Older imports sometimes lost the delimiter between two source columns.
// Split a clearly date-shaped terminal span, not an arbitrary year in a title.
const month = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[.]?\s+`;
const year = "(?:19|20)\\d{2}";
const bound = `(?:${month})?${year}`;
const range = `${bound}\\s*(?:[–—-]|\\bto\\b)\\s*(?:${bound}|Present|Current|Now)`;
const supportedSuffix = new RegExp(`^(?:${range}|${bound}|Present|Current|Now)$`, "iu");
const delimitedSuffix = new RegExp(`(?:\\s+(?:[|–—·•]\\s+|\\()|\\s{2,})(${range})(?:\\))?$`, "iu");
const collapsedSuffix = new RegExp(
  `\\s+((?:${month}${year}\\s*(?:[–—-]|\\bto\\b)\\s*(?:${bound}|Present|Current|Now)|${year}\\s*(?:[–—-]|\\bto\\b)\\s*(?:${month}${year}|Present|Current|Now)))$`,
  "iu",
);

function legacyRolePart(text: string) {
  const value = text.trimEnd();
  const pipe = value.lastIndexOf("|");
  const pipeTail = pipe < 0 ? "" : value.slice(pipe + 1).trimStart();
  if (supportedSuffix.test(pipeTail)) return { titleEnd: pipe, dateStart: value.length - pipeTail.length, dateEnd: value.length };
  const match = delimitedSuffix.exec(value) ?? collapsedSuffix.exec(value);
  if (!match || !value.slice(0, match.index).trim()) return null;
  const dateStart = match.index + match[0].indexOf(match[1]);
  return { titleEnd: match.index, dateStart, dateEnd: dateStart + match[1].length };
}

function dateIdentity(text: string) {
  return text.normalize("NFKC").replace(/[–—]/gu, "-").replace(/\s+/gu, "").toLowerCase();
}

/** Employers, legacy subtitles, and roles can carry dates. */
export function supportsDateRow(type: ResumeNodeType) {
  return type === "role" || type === "experience" || type === "subtitle";
}

/** Project an explicit or unambiguous legacy suffix without mutating stored text. */
export function roleParts(text: string, runs: RichTextRun[], typedDate?: string) {
  const explicit = typedDate?.trim();
  const legacy = legacyRolePart(text);
  const suffix = legacy && text.slice(legacy.dateStart, legacy.dateEnd);
  if (!legacy || (explicit && suffix && dateIdentity(explicit) !== dateIdentity(suffix))) {
    return { title: runs, dates: explicit ? [{ text: explicit }] : [] };
  }
  const title = text.slice(0, legacy.titleEnd);
  return {
    title: sliceInlineRuns(runs, title.length - title.trimStart().length, title.trimEnd().length),
    dates: explicit ? [{ text: explicit }] : sliceInlineRuns(runs, legacy.dateStart, legacy.dateEnd),
  };
}
