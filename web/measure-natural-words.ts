import {exactPdfFaceCoversText} from "./pdf-font-review.ts";
import type {PdfNaturalSpaceMeasure} from "./pdf-explicit-space-review.ts";
export type NaturalWordsMetric=Omit<PdfNaturalSpaceMeasure,"sourceId"|"blockId">;
const point=72/96;
/** CSSOM serializes px fractions; only the actual canonical model value is
 * admissible as a source-size witness, not a rounded display measurement. */
export function verifiedNaturalWordSize(canonical:string|undefined,computedPx:number):number|undefined{
 if(canonical===undefined||!canonical.trim())return;
 const size=Number(canonical);
 return Number.isFinite(size)&&size>=6&&size<=24&&Number.isFinite(computedPx)&&computedPx>0&&Math.abs(size-computedPx*point)<=.005?size:undefined;
}
const shapeKeys=["fontFamily","fontSize","fontWeight","fontStyle","fontKerning","fontFeatureSettings","fontVariationSettings","fontVariant","fontSynthesis","textRendering","textTransform"] as const;
/** Temporary natural-width probe. All visible source text nodes must use the
 * same independently loaded static face and shaping settings. Preserve the
 * actual inline run boundaries; measure each complete word using real Range
 * geometry in the detached no-tracking, no-word-spacing clone. */
export function measureNaturalWords(block:HTMLElement):NaturalWordsMetric|undefined{
 if(block.closest("[data-layout]")||block.querySelector(".sheet-dates,.sheet-trailing-detail,[data-inline-space]"))return;
 const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),nodes:Text[]=[];
 while(walker.nextNode()){
  const node=walker.currentNode as Text;
  if(node.textContent&&node.parentElement&&!node.parentElement.closest(".sheet-marker"))nodes.push(node);
 }
 if(!nodes.length||nodes.length>128)return;
 const text=nodes.map(n=>n.textContent??"").join("");
 if(!text||text!==text.trim()||text.length>2000||/[\t\r\n]| {2,}/u.test(text))return;
 const lexical=[...text.matchAll(/\S+/gu)];if(lexical.length<4||lexical.length>128)return;
 const css=getComputedStyle(nodes[0].parentElement!),px=parseFloat(css.fontSize),weight=parseFloat(css.fontWeight),sizePt=verifiedNaturalWordSize(block.dataset.proofSizePt,px);
 if(!Number.isFinite(px)||!Number.isFinite(weight)||px<=0||sizePt===undefined||
  css.textTransform!=="none"||!["normal","italic"].includes(css.fontStyle))return;
 for(const n of nodes){const style=getComputedStyle(n.parentElement!);if(shapeKeys.some(k=>style[k]!==css[k])||style.direction!=="ltr")return;}
 const family=css.fontFamily.split(",")[0].trim().replace(/^["']|["']$/gu,"");if(!family.endsWith(" Resume"))return;
 const loaded=[...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight===String(weight)&&(f.style||"normal")===css.fontStyle);
 if(!loaded||!document.fonts.check(`${css.fontStyle} ${weight} ${px}px "${family}"`,text))return;
 const face={font:family.slice(0,-7),weight,italic:css.fontStyle==="italic"};
 if(!exactPdfFaceCoversText(face,text))return;
 const clone=document.createElement("span");
 Object.assign(clone.style,{position:"fixed",top:"0",left:"0",visibility:"hidden",pointerEvents:"none",display:"inline-block",whiteSpace:"pre",width:"max-content",letterSpacing:"0px",wordSpacing:"0px",margin:"0",padding:"0",border:"0",direction:"ltr"});
 for(const key of shapeKeys)clone.style.setProperty(key.replace(/[A-Z]/g,m=>"-"+m.toLowerCase()),css[key]);
 const offsetNodes:{node:Text;start:number;end:number}[]=[];let cursor=0;
 for(const source of nodes){
  const span=document.createElement("span"),node=document.createTextNode(source.textContent??"");span.append(node);clone.append(span);
  offsetNodes.push({node,start:cursor,end:cursor+node.length});cursor+=node.length;
 }
 document.body.append(clone);
 const range=document.createRange();
 try{
  range.selectNodeContents(clone);const whole=range.getBoundingClientRect(),naturalWidthPt=whole.width*point;
  if(!Number.isFinite(naturalWidthPt)||naturalWidthPt<=0)return;
  const words:NonNullable<NaturalWordsMetric["words"]>=[];
  for(const match of lexical){
   const start=match.index,end=start+match[0].length,a=offsetNodes.find(n=>start>=n.start&&start<n.end),b=offsetNodes.find(n=>end>n.start&&end<=n.end);if(!a||!b)return;
   range.setStart(a.node,start-a.start);range.setEnd(b.node,end-b.start);
   const rects=[...range.getClientRects()];if(!rects.length||rects.some(r=>r.height<=0||Math.abs(r.top-rects[0].top)>.1))return;
   const word=range.getBoundingClientRect(),widthPt=word.width*point;if(!Number.isFinite(widthPt)||widthPt<=0)return;
   const leftPt=(word.left-whole.left)*point,rightPt=(word.right-whole.left)*point;
   words.push({start,end,text:match[0],widthPt,face,sizePt,leftPt,rightPt});
  }
  // Measure the actual natural blank from the same clone and face; reject
  // variable contextual advances rather than replacing them with an average.
  const advances:number[]=[],spaces:{offset:number;spacePt:number}[]=[];
  for(let i=0;i<text.length;i++)if(text[i]===" "){
   const n=offsetNodes.find(n=>i>=n.start&&i<n.end);if(!n)return;
   range.setStart(n.node,i-n.start);range.setEnd(n.node,i-n.start+1);
   const width=range.getBoundingClientRect().width*point;if(!Number.isFinite(width)||width<=0)return;advances.push(width);spaces.push({offset:i,spacePt:width});
  }
  if(!advances.length||Math.max(...advances)-Math.min(...advances)>.025)return;
  const naturalSpacePt=advances.reduce((a,b)=>a+b,0)/advances.length;
  return {text,face,sizePt,naturalWidthPt,naturalSpacePt,words,spaces};
 }finally{clone.remove();}
}
