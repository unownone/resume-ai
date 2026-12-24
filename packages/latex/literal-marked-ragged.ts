import type {RichTextRun} from "../domain/types.ts";
import {safeHref} from "../domain/rich-text.ts";

/** Exact, closed literal grammar: ordinary ASCII prose, standard hyperlink
 * text, and a single unbreakable underlined word. No local macro, ulem,
 * nested group, font/space mutation, manual break, or discretionary input.
 * Preserve per-character link and underline membership from the real parser. */
export function proveLiteralMarkedRagged(raw:string,runs:readonly RichTextRun[]):boolean{
 const source=raw.trim();if(!source||source.length>3000||/\n[ \t\r]*\n/u.test(source))return false;
 const expected:{text:string;href?:string;underline?:true}[]=[];
 const command=/\\href\{(https:\/\/[^{}\\\s%#]+)\}\{([A-Za-z0-9]+(?: [A-Za-z0-9]+)*)\}|\\underline\{([A-Za-z0-9]+)\}/gu;
 let start=0,linkCount=0,underlineCount=0;
 const ordinary=(value:string)=>{if(!/^[A-Za-z0-9.,:;!?()'"\- \t\r\n]*$/u.test(value)||/ {2,}/u.test(value))return false;if(value)expected.push({text:value.replace(/\s+/gu," ")});return true;};
 for(const match of source.matchAll(command)){
  if(!ordinary(source.slice(start,match.index))||match.index!>0&&!/\s/u.test(source[match.index!-1])||match.index!+match[0].length<source.length&&!/\s/u.test(source[match.index!+match[0].length]))return false;
  if(match[1]){const href=safeHref(match[1]);if(!href||href!==match[1]||++linkCount>4)return false;expected.push({text:match[2],href});}
  else {if(++underlineCount>4)return false;expected.push({text:match[3],underline:true});}
  start=match.index!+match[0].length;
 }
 if(!ordinary(source.slice(start))||!linkCount||!underlineCount)return false;
 if(runs.some(r=>r.bold||r.italic||r.strike||r.sizePt!==undefined||r.spacePt!==undefined))return false;
 const chars=(items:readonly {text:string;href?:string;underline?:boolean}[])=>items.flatMap(r=>Array.from(r.text,text=>({text,href:r.href??null,underline:!!r.underline})));
 // The source parser may retain one trailing whitespace at an explicit
 // paragraph boundary; it is not part of the editable visible paragraph.
 const actual=chars(runs);while(actual[0]?.text===" ")actual.shift();while(actual.at(-1)?.text===" ")actual.pop();
 return JSON.stringify(chars(expected))===JSON.stringify(actual);
}
