import type { ResumeNode } from "../packages/domain/types.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";

// Proof is per visible code-unit, not a guessed accent or dominant color.
export function exactSourceTextColors(source:PdfEvidence,sourceId:string): (string|undefined)[]|undefined {
  const row=source.evidence.rows.find(r=>r.sourceId===sourceId);
  const items=source.visualEvidence?.rows[sourceId];
  if(!row||!items?.length)return;
  const text=row.runs.map(r=>r.text).join("");
  const colors=new Array<string|undefined>(text.length);let cursor=0;
  for(const item of items){
    const {start,end}=item;
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<cursor||end<=start||end>text.length||
      text.slice(start,end)!==item.text||text.slice(cursor,start).trim())return;
    const color=item.color&&/^#[0-9a-f]{6}$/iu.test(item.color)?item.color.toLowerCase():undefined;
    for(let i=start;i<end;i++)if(/\S/u.test(text[i]))colors[i]=color;
    cursor=end;
  }
  if(text.slice(cursor).trim())return;
  return colors;
}
export function exactSpanColor(text:string,colors:readonly (string|undefined)[],start=0,end=text.length):string|undefined {
  const result=new Set<string>();
  for(let i=start;i<end;i++)if(/\S/u.test(text[i])){if(!colors[i])return;result.add(colors[i]!);}
  if(result.size===1)return [...result][0];
}
const key=(href:string,text:string)=>JSON.stringify([href,text]);
/** Existing design accent may be proposed only if every exact source link,
 * every reviewed link and every staged visible link match one-to-one, and all
 * source label glyphs share one independently verified color. */
export function proposePdfLinkAccent(source:PdfEvidence,review:ImportEvidence,nodes:readonly ResumeNode[]):{color:string;count:number}|undefined {
  if(review.format!=="pdf"||source.warnings.some(w=>/link|annotation|rotated_text_order/u.test(w.code)))return;
  const links:string[]=[], colors=new Set<string>();
  for(const row of source.evidence.rows){
    if(!row.runs.some(r=>r.link))continue;
    const rowColors=exactSourceTextColors(source,row.sourceId),text=row.runs.map(r=>r.text).join("");
    if(!rowColors)return;
    let start=0;
    for(const run of row.runs){
      const end=start+run.text.length;
      if(run.link){
        const color=exactSpanColor(text,rowColors,start,end);
        if(!color||run.link.evidence!=="exact-annotation-span")return;
        colors.add(color);links.push(key(run.link.href,run.text));
      }
      start=end;
    }
  }
  if(!links.length||colors.size!==1)return;
  const reviewed:string[]=[];for(const row of review.rows)for(const run of row.runs)if(run.link){
    if(run.link.evidence!=="exact-annotation-span")return;
    reviewed.push(key(run.link.href,run.text));
  }
  const visible:string[]=[];
  function visit(items:readonly ResumeNode[]){for(const node of items){if(node.hidden)continue;
    for(const run of node.richText??[])if(run.href)visible.push(key(run.href,run.text));
    visit(node.children??[]);
  }}visit(nodes);
  const expected=JSON.stringify(links.sort());
  if(JSON.stringify(reviewed.sort())!==expected||JSON.stringify(visible.sort())!==expected)return;
  return {color:[...colors][0],count:links.length};
}
