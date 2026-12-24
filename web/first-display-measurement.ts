import {validateFirstDisplayBox,type FirstDisplayBox} from "../packages/domain/flow-layout.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
const near=(a:number,b:number,t=.05)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const round=(n:number)=>Math.round(n*10000)/10000;

/** Browser baselines can be quantized independently of subpixel linebox
 * heights. A provisional, fully measured compact pair may correct at most
 * a 1pt height residual and half-point inset residual relative to the
 * source-pitch proof. Actual glyph baselines, line membership, nonoverlap,
 * exact face and normal fit still need the final ordinary acceptance.
 * No page/raster/glyph-size fit objective enters this calculation. */
export function refineFirstDisplayBox(initial:FirstDisplayBox,current:FirstDisplayBox,normal:readonly RegionParagraphMetric[],provisional:readonly RegionParagraphMetric[]):FirstDisplayBox|undefined{
 if(!validateFirstDisplayBox(initial)||!validateFirstDisplayBox(current)||
    JSON.stringify({...initial,heightPt:undefined,compensatedTopInsetMm:undefined})!==JSON.stringify({...current,heightPt:undefined,compensatedTopInsetMm:undefined}))return;
 const find=(rows:readonly RegionParagraphMetric[],id:string)=>{const a=rows.filter(m=>m.id===id);return a.length===1?a[0]:undefined;};
 const a=find(normal,initial.firstId),b=find(normal,initial.nextId),p=find(provisional,initial.firstId),q=find(provisional,initial.nextId);
 if(!a||!b||!p||!q||![a,b,p,q].every(m=>m.region==="lead"&&m.segment===a.segment&&
    m.lineCount===1&&m.lines===1&&m.inkFace&&[m.height,m.top,m.baseline,m.lineHeight,m.size,m.inkAscentPt,m.inkDescentPt].every(Number.isFinite))||
    !near(a.height,initial.normalHeightPt)||!near(a.baseline,initial.sourceFirstBaselinePt,.25)||
    !near(p.height,current.heightPt)||!near(p.lineHeight,current.heightPt)||!near(q.height,b.height)||
    !near(a.size,p.size)||!near(b.size,q.size)||JSON.stringify(a.inkFace)!==JSON.stringify(p.inkFace)||JSON.stringify(b.inkFace)!==JSON.stringify(q.inkFace)||
    !near(p.left,a.left)||!near(q.left,b.left)||!near(p.marginBefore,a.marginBefore)||!near(q.marginBefore,b.marginBefore)||
    !near(q.top-p.top,p.height+q.marginBefore)||p.height<p.inkAscentPt!+p.inkDescentPt!+.25||
    q.baseline-q.inkAscentPt!<p.baseline+p.inkDescentPt!+.25)return;
 const firstError=initial.sourceFirstBaselinePt-p.baseline,nextError=initial.sourceNextBaselinePt-q.baseline;
 if(Math.abs(firstError)<=.25&&Math.abs(nextError)<=.25)return current;
 if(Math.max(Math.abs(firstError),Math.abs(nextError))>.75)return;
 // Directly place the two ordinary linebox tops to recover the measured
 // source glyph baselines using this actual local baseline offset. Reprobe
 // since Chromium may change its own offset at the new physical height.
 const heightPt=round(current.heightPt+nextError-firstError),
   compensatedTopInsetMm=round(current.compensatedTopInsetMm+firstError*25.4/72);
 if(Math.abs(heightPt-initial.heightPt)>1||heightPt<a.size*.8||heightPt<p.inkAscentPt!+p.inkDescentPt!+.25)return;
 const refined={...current,heightPt,compensatedTopInsetMm};
 return validateFirstDisplayBox(refined)?refined:undefined;
}
