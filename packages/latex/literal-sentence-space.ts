import type {RichTextRun} from "../domain/types.ts";
/** A literal article sentence ending in a lowercase letter + period,
 * followed by a single ordinary blank and uppercase letter. No macro,
 * comments, local font, accents, escaped separators, or explicit spacing.
 * The kernel standard spacefactor is 3000; natural glue adds fontdimen7.
 */
export function proveLiteralSentenceSpaces(raw:string,runs:readonly RichTextRun[]):number[]{
 const input=raw.trim();
 if(!input||input.length>1800||/\n[ \t\r]*\n/u.test(input)||!/^[A-Za-z0-9.,:;!?()'"\- \t\r\n]+$/u.test(input)||
    runs.some(r=>r.href||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined))return [];
 const normalized=input.replace(/\s+/gu," ");
 if(normalized!==runs.map(r=>r.text).join("").trim())return [];
 const offsets=[...normalized.matchAll(/[a-z]\. (?=[A-Z])/gu)].map(m=>m.index!+2);
 return offsets.length>0&&offsets.length<=4?offsets:[];
}
