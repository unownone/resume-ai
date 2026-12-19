import { sliceInlineRuns } from "../packages/domain/rich-text.ts";
import type { RichTextRun } from "../packages/domain/types.ts";

/** Keep a stored date distinct from the title. A pipe remains a legacy import format. */
export function roleParts(text: string, runs: RichTextRun[], typedDate?: string) {
  const split = text.lastIndexOf("|");
  const tail = split < 0 ? "" : text.slice(split + 1).trim();
  if (split < 0 || !tail || typedDate?.trim() && tail !== typedDate.trim()) {
    return { title: runs, dates: typedDate?.trim() ? [{ text: typedDate.trim() }] : [] };
  }
  const title = text.slice(0, split);
  const remainder = text.slice(split + 1);
  return {
    title: sliceInlineRuns(runs, title.length - title.trimStart().length, title.trimEnd().length),
    dates: typedDate?.trim() ? [{ text: typedDate.trim() }] : sliceInlineRuns(
      runs, split + 1 + remainder.length - remainder.trimStart().length, text.trimEnd().length,
    ),
  };
}
