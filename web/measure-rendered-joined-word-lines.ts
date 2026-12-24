import {exactPdfFaceCoversText} from "./pdf-font-review.ts";
import {verifiedNaturalWordSize} from "./measure-natural-words.ts";
import type {MeasuredJoinedWordLines,SourceJoinedWord} from "./pdf-joined-blank-review.ts";
const shapeKeys=["fontFamily","fontSize","fontWeight","fontStyle","fontKerning","fontFeatureSettings","fontVariationSettings","fontVariant","fontSynthesis","textRendering","textTransform"] as const;
/** Only called after a source exact explicit-space proposal. Observe natural
 * rendered word membership and physical edges in this actual sheet; never
 * infer a line break from source text length, glyph-fit or requested style. */
export function measureRenderedJoinedWordLines(block:HTMLElement,requireExplicit=true,titleOnly=false):MeasuredJoinedWordLines|undefined{
 if(requireExplicit&&!block.querySelector("[data-inline-space]")||block.querySelector(".sheet-trailing-detail,[data-inline-heading-id]")||!titleOnly&&block.querySelector(".sheet-dates"))return;
 const sheet=block.closest<HTMLElement>(".resume-sheet");if(!sheet)return;
 const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),nodes:{node:Text;start:number;end:number}[]=[];let text="";
 while(walker.nextNode()){
  const n=walker.currentNode as Text,parent=n.parentElement;
  if(!n.textContent||!parent||parent.closest(".sheet-marker")||titleOnly&&parent.closest(".sheet-dates"))continue;
  nodes.push({node:n,start:text.length,end:text.length+n.length});text+=n.textContent;
 }
 if(!nodes.length||nodes.length>128||!text||text!==text.trim()||text.length>2000||/[\t\r\n]| {2,}/u.test(text))return;
 const words=[...text.matchAll(/\S+/gu)];if(words.length<4||words.length>128)return;
 const css=getComputedStyle(nodes[0].node.parentElement!),px=parseFloat(css.fontSize),weight=parseFloat(css.fontWeight),sizePt=verifiedNaturalWordSize(block.dataset.proofSizePt,px);
 if(sizePt===undefined||!Number.isFinite(weight)||css.textTransform!=="none"||!["normal","italic"].includes(css.fontStyle))return;
 for(const n of nodes){const style=getComputedStyle(n.node.parentElement!);if(shapeKeys.some(k=>style[k]!==css[k])||style.direction!=="ltr")return;}
 const family=css.fontFamily.split(",")[0].trim().replace(/^["']|["']$/gu,"");
 if(!family.endsWith(" Resume"))return;
 const face={font:family.slice(0,-7),weight,italic:css.fontStyle==="italic"};
 if(!exactPdfFaceCoversText(face,text)||![...document.fonts].some(f=>f.status==="loaded"&&f.family.replace(/^["']|["']$/gu,"")===family&&f.weight===String(weight)&&(f.style||"normal")===css.fontStyle)||
   !document.fonts.check(`${css.fontStyle} ${weight} ${px}px "${family}"`,text))return;
 const s=sheet.getBoundingClientRect(),pt=.75,lines:{start:number;end:number;words:SourceJoinedWord[]}[]=[],range=document.createRange();
 let top:number|undefined;
 for(const word of words){
  const start=word.index,end=start+word[0].length,a=nodes.find(n=>start>=n.start&&start<n.end),b=nodes.find(n=>end>n.start&&end<=n.end);
  if(!a||!b)return;range.setStart(a.node,start-a.start);range.setEnd(b.node,end-b.start);
  const rects=[...range.getClientRects()];if(!rects.length||rects.some(r=>r.width<=0||r.height<=0||Math.abs(r.top-rects[0].top)>.1))return;
  const rect=range.getBoundingClientRect(),leftPt=(rect.left-s.left)*pt,rightPt=(rect.right-s.left)*pt;
  if(!Number.isFinite(leftPt)||!Number.isFinite(rightPt)||leftPt>=rightPt||top!==undefined&&rect.top<top-.1)return;
  const measured={start,end,text:word[0],leftPt,rightPt};
  if(top===undefined||rect.top-top>.1){lines.push({start,end,words:[measured]});top=rect.top;}
  else{const line=lines.at(-1)!;if(leftPt<line.words.at(-1)!.rightPt-.025)return;line.end=end;line.words.push(measured);}
  if(lines.length>4)return;
 }
 return {text,face,sizePt,lines};
}
