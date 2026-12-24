import type {RichTextRun} from "../domain/types.ts";
import {safeHref} from "../domain/rich-text.ts";
/** A closed standard article item with ordinary literal words and a single
 * explicit HTTPS link. Escaped query ampersands are decoded exactly. No
 * macro, punctuation spacing factor, manual break or style mutation. */
export function proveLiteralLinkedBullet(raw:string,runs:readonly RichTextRun[]):boolean{
 const text=raw.trim();if(text.length>1500||/\n[ \t\r]*\n/u.test(text))return false;
 const match=/^([A-Za-z0-9]+(?: [A-Za-z0-9]+)* )\\href\{(https:\/\/[A-Za-z0-9:/?=._~-]+(?:\\&[A-Za-z0-9:/?=._~-]+)*)\}\{([A-Za-z0-9]+(?: [A-Za-z0-9]+)*)\}( [A-Za-z0-9]+(?: [A-Za-z0-9]+)*[.]?)$/u.exec(text);
 if(!match)return false;
 const url=match[2].replace(/\\&/gu,"&");if(!safeHref(url)||safeHref(url)!==url)return false;
 const expected=[{text:match[1]},{text:match[3],href:url},{text:match[4]}];
 if(runs.some(r=>r.bold||r.italic||r.underline||r.strike||r.sizePt!==undefined||r.spacePt!==undefined))return false;
 const chars=(rs:readonly {text:string;href?:string}[])=>rs.flatMap(r=>Array.from(r.text,text=>({text,href:r.href??null})));
 const actual=chars(runs);while(actual[0]?.text===" ")actual.shift();while(actual.at(-1)?.text===" ")actual.pop();
 return JSON.stringify(chars(expected))===JSON.stringify(actual);
}
