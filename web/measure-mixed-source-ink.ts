import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import {exactPdfFaceCoversText} from "./pdf-font-review.ts";
export type MixedSourceInkRun={text:string;face?:{font:string;weight:number;italic:boolean};sizePt?:number;baselinePt?:number};
/** Exact actual one-line mixed historical text face witnesses. Each visible
 * leaf must have a loaded static face and invariant measured baseline. */
export function measureMixedSourceInk(block:HTMLElement,sheetTop:number):MixedSourceInkRun[]|undefined{
 if(block.querySelector(".sheet-marker,.sheet-dates,.sheet-trailing-detail,.sheet-inline-heading,[data-inline-space]"))return;
 const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),leaves:Text[]=[];
 while(walker.nextNode()){const t=walker.currentNode as Text;if(t.data)leaves.push(t);}
 if(leaves.length<2||leaves.length>40||leaves.reduce((n,t)=>n+t.length,0)>2000)return;
 const primaryStyles=new Set(leaves.filter(t=>t.data.trim()).map(t=>{const c=getComputedStyle(t.parentElement!);return [c.fontFamily,c.fontWeight,c.fontStyle,c.fontSize].join("|");}));
 if(primaryStyles.size<2)return;
 const point=72/96,styles=new Set<string>(),result:MixedSourceInkRun[]=[];
 for(const t of leaves){
  if(!t.data.trim()){result.push({text:t.data});continue;}
  const p=t.parentElement;if(!p)return;
  const css=getComputedStyle(p),family=css.fontFamily.split(",")[0].trim().replace(/^["']|["']$/gu,""),font=family.endsWith(" Resume")?family.slice(0,-7):"";
  const weight=Number(css.fontWeight),size=Number.parseFloat(css.fontSize);
  if(!Object.hasOwn(historicalPortableFamilies,font)||!Number.isFinite(weight)||!Number.isFinite(size)||size<=0||css.direction!=="ltr"||css.textTransform!=="none"||
     !["normal","italic"].includes(css.fontStyle)||!exactPdfFaceCoversText({font,weight,italic:css.fontStyle==="italic"},t.data)||
     !document.fonts.check(`${css.fontStyle} ${weight} ${size}px "${family}"`,t.data)||
     ![...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight===String(weight)&&(f.style||"normal")===css.fontStyle))return;
  const r=document.createRange();r.selectNodeContents(t);if(r.getClientRects().length!==1)return;
  styles.add([font,weight,css.fontStyle,size].join("|"));result.push({text:t.data,face:{font,weight,italic:css.fontStyle==="italic"},sizePt:size*point});
 }
 if(styles.size<2)return;
 const rect=(r:DOMRect)=>[r.left,r.top,r.width,r.height],snap=()=>[rect(block.getBoundingClientRect()),...leaves.flatMap(t=>{const r=document.createRange();r.selectNodeContents(t);return [...r.getClientRects()].map(rect);})];
 const before=snap(),same=(a:number[][],b:number[][])=>a.length===b.length&&a.every((r,i)=>r.every((v,j)=>Math.abs(v-b[i][j])<.02));
 const marker=document.createElement("span");Object.assign(marker.style,{display:"inline-block",width:"0px",height:"0px",margin:"0",padding:"0",border:"0",verticalAlign:"baseline"});
 for(const [i,t] of leaves.entries()){
  if(!result[i].face)continue;
  const parent=t.parentNode;if(!parent)return;parent.insertBefore(marker,t);let y:number,unchanged:boolean;
  try{y=marker.getBoundingClientRect().bottom;unchanged=same(before,snap());}finally{marker.remove();}
  if(!unchanged||!same(before,snap())||!Number.isFinite(y))return;
  result[i].baselinePt=(y-sheetTop)*point;
 }
 const baseline=result.find(r=>r.face)?.baselinePt;
 if(baseline===undefined||result.some(r=>r.face&&Math.abs(r.baselinePt!-baseline)>.05))return;
 return result;
}
