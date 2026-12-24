import type {PdfObservedText,PdfVisualEvidence} from "./pdf-visual-evidence.ts";
import type {PdfTextSegment} from "./pdf-link-segments.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {validatePdfFontResourceEvidence} from "./pdf-font-version.ts";
export type PdfPaintFontBinding={sourceId:string;resourceKey:string};
const near=(a:number,b:number,t=.025)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const validIndex=(x:unknown):x is number=>Number.isInteger(x)&&Number(x)>=0&&Number(x)<20000;
const finiteBox=(b:readonly number[])=>b.length===4&&b.every(Number.isFinite)&&b[2]>b[0]&&b[3]>b[1];
/** Bind an observed physical text span to exactly one actual vetted showText
 * resource. Unlike rowFontResources, adjacent mixed faces may each retain
 * their own scalar identity. No font program or operator list is persisted. */
export function bindPdfPaintFontResources(page:number,geometry:readonly {sourceId:string;bbox:readonly number[]}[],visual:PdfVisualEvidence,segments:readonly PdfTextSegment[],convert:(x:number,y:number)=>number[]):Record<string,PdfPaintFontBinding>{
 const result:Record<string,PdfPaintFontBinding>=Object.create(null);
 if(!Number.isInteger(page)||page<1||geometry.length>180||segments.length>20000||!visual.fontResources)return result;
 const byPaint=new Map<number,PdfTextSegment[]>();for(const s of segments){if(!validIndex(s.paintIndex))continue;const found=byPaint.get(s.paintIndex)??[];found.push(s);byPaint.set(s.paintIndex,found);}
 const used=new Set<number>(),ambiguous=new Set<number>();
 for(const {sourceId,bbox} of geometry){
  const spans=visual.rows[sourceId];if(!spans||spans.length>64)continue;
  for(const o of spans){
   if(!o.text.trim()||!validIndex(o.paintIndex))continue;
   const index=o.paintIndex,key=page+":"+index;
   if(used.has(index)){ambiguous.add(index);delete result[key];continue;}used.add(index);
   const matches=byPaint.get(index);if(matches?.length!==1)continue;const s=matches[0],resourceKey=page+":"+s.fontId,resource=visual.fontResources[resourceKey];
   if(!validatePdfFontResourceEvidence(resource)||resource.page!==page||resource.resourceId!==s.fontId||resource.faceName!==o.faceName||s.text!==o.text||
    !Number.isFinite(o.sizePt)||!near(s.size,o.sizePt!,.01)||!finiteBox(o.bbox)||!finiteBox(bbox)||!near(o.bbox[3],bbox[3],.05)||o.bbox[0]<bbox[0]-.025||o.bbox[2]>bbox[2]+.5||!Number.isInteger(o.start)||!Number.isInteger(o.end)||o.end-o.start!==o.text.length)continue;
   const baseline=convert(s.x,s.y),right=convert(s.endX,s.y),top=convert(s.x,s.y+s.size);
   // Source geometry is independently rounded to millipoints. The existing
   // complete item/operator correspondence allows a .5pt terminal edge
   // bound; all other axes use its stricter .025pt physical proof.
   if(![...baseline,...right,...top].every(Number.isFinite)||!near(o.bbox[0],baseline[0])||!near(o.bbox[1],top[1])||
      !near(o.bbox[2],right[0],.5)||!near(o.bbox[3],baseline[1])||!near(baseline[1],right[1])||!near(baseline[0],top[0]))continue;
   result[key]={sourceId,resourceKey};
  }
 }
 for(const i of ambiguous)delete result[page+":"+i];
 return result;
}
/** Revalidate bounded scalar references on exact independent extraction merge.
 * A binding is advisory only and must identify one source observation, never
 * an unrelated row, duplicate painted span or bare PostScript name. */
export function validatePdfPaintFontBindings(source:PdfEvidence,visual:PdfVisualEvidence):boolean{
 const entries=Object.entries(visual.paintFontResources??{});
 if(entries.length>source.evidence.rows.length*64||entries.length>11520)return false;
 const observed=new Map<string,{sourceId:string;span:PdfObservedText}[]>();
 for(const row of source.evidence.rows){
  for(const span of visual.rows[row.sourceId]??[]){
   if(!span.text.trim()||!validIndex(span.paintIndex))continue;
   const key=row.page+":"+span.paintIndex,prior=observed.get(key)??[];prior.push({sourceId:row.sourceId,span});observed.set(key,prior);
  }
 }
 return entries.every(([key,binding])=>{
  if(!binding||typeof binding!=="object"||Object.keys(binding).length!==2||!Object.hasOwn(binding,"sourceId")||!Object.hasOwn(binding,"resourceKey"))return false;
  const hits=observed.get(key),row=source.evidence.rows.find(r=>r.sourceId===binding.sourceId),resource=visual.fontResources?.[binding.resourceKey];
  if(hits?.length!==1||hits[0].sourceId!==binding.sourceId||!row||!validatePdfFontResourceEvidence(resource)||resource.page!==row.page||
    binding.resourceKey!==resource.page+":"+resource.resourceId||resource.faceName!==hits[0].span.faceName||!finiteBox(hits[0].span.bbox))return false;
  const p=source.pages.find(p=>p.page===row.page&&!p.rotation),g=p?.rows.find(x=>x.sourceId===row.sourceId),s=hits[0].span;
  return !!g&&finiteBox(g.bbox)&&near(s.bbox[3],g.bbox[3],.05)&&s.bbox[0]>=g.bbox[0]-.025&&s.bbox[2]<=g.bbox[2]+.5&&
    Number.isFinite(s.sizePt)&&row.runs.map(r=>r.text).join("").slice(s.start,s.end)===s.text;
 });
}
