import {safeHref} from "../packages/domain/rich-text.ts";
import type {TextInk} from "./print-geometry.ts";

/** Only a contiguous visible same-target label with verified measured
 * whitespace is grouped. A line-edge gap cannot create an isolated link. */
export function groupFixedSpaceInkLinks<T extends Pick<TextInk,"text"|"href"|"fixedSpace">>(line:readonly T[]):{items:T[];href?:string}[]{
 const groups:{items:T[];href?:string}[]=[];
 for(let i=0;i<line.length;){
  const item=line[i],href=safeHref(item.href);
  if(!href){groups.push({items:[item]});i++;continue;}
  let end=i+1;while(end<line.length&&safeHref(line[end].href)===href)end++;
  const label=line.slice(i,end);
  const bounded=(r:T,k:number)=>r.fixedSpace&&r.text===" "&&/\S$/u.test(label[k-1]?.text??"")&&/^\S/u.test(label[k+1]?.text??"");
  let start=0;
  const flush=(stop:number)=>{
   const items=label.slice(start,stop);if(!items.length)return;
   if(items.some((r,k)=>bounded(r,start+k)))groups.push({items:[...items],href});
   else for(const r of items)groups.push({items:[r],...(!r.fixedSpace?{href}:{})});
  };
  for(let k=0;k<label.length;k++)if(label[k].fixedSpace&&!bounded(label[k],k)){flush(k);groups.push({items:[label[k]]});start=k+1;}
  flush(label.length);i=end;
 }
 return groups;
}
