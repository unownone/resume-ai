import type {ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import type {PdfTextSegment} from "./pdf-link-segments.ts";
import type {PdfVisualPage,PdfBox} from "./pdf-visual-evidence.ts";
export type BorderlessLink={href:string;text:string;bbox:PdfBox};
type Annotation={subtype?:string;url?:string;unsafeUrl?:string;rect?:number[];quadPoints?:unknown;annotationFlags?:unknown;borderStyle?:{width?:unknown};hasAppearance?:unknown;rotation?:unknown;oc?:unknown};
/** Metadata-only proof: every displayed annotation is a simple borderless
 * link with one exact horizontal embedded-glyph command. No inferred label. */
export function verifiedBorderlessLinks(annotations:readonly Annotation[],segments:readonly PdfTextSegment[],convert:(x:number,y:number)=>number[],rotation:number):BorderlessLink[]|undefined {
 if(rotation!==0||annotations.length>2400)return;
 const result:BorderlessLink[]=[];
 for(const annotation of annotations){
   const {subtype,rect,borderStyle,annotationFlags,hasAppearance,quadPoints,oc}=annotation;
   const href=annotation.unsafeUrl??annotation.url;
   if(subtype!=="Link"||!href||!rect||rect.length!==4||!rect.every(Number.isFinite)||
      (annotationFlags!==0&&annotationFlags!==4)||borderStyle?.width!==0||hasAppearance!==false||annotation.rotation!==0||quadPoints!=null||oc!=null)return;
   const l=Math.min(rect[0],rect[2]),r=Math.max(rect[0],rect[2]),b=Math.min(rect[1],rect[3]),t=Math.max(rect[1],rect[3]);
   const matching=segments.filter(s=>s.text.trim()===s.text&&s.text.length>0&&s.size>=6&&s.size<=60&&b<=s.y&&t>=s.y&&t-b<=s.size*1.5&&s.x>=l-.05&&s.endX<=r+.05&&Math.abs(l-s.x)<=1.25&&Math.abs(r-s.endX)<=1.25);
   if(matching.length!==1)return;
   const s=matching[0];
   if(segments.some(other=>other!==s&&Math.abs(other.y-s.y)<=.75&&other.x<r-.025&&other.endX>l+.025))return;
   const a=convert(l,b),z=convert(r,t);if(a.length!==2||z.length!==2||![...a,...z].every(Number.isFinite))return;
   result.push({href,text:s.text,bbox:[Math.min(a[0],z[0]),Math.min(a[1],z[1]),Math.max(a[0],z[0]),Math.max(a[1],z[1])]});
 }
 return result;
}
const linkKey=(href:string,text:string)=>JSON.stringify([href,text]);
function noNearbyPaint(page:PdfVisualPage,link:BorderlessLink){
 const [l,t,r,b]=link.bbox;
 // A border or any vector/image ink within/near the annotation can express
 // an authored decoration. Reject ambiguity rather than guess no underline.
 return page.elements.every(e=>{
   const [x,y,z,w]=e.bbox,margin=1.5+(e.strokeWidthPt??0)/2;
   return z<l-margin||x>r+margin||w<t-margin||y>b+margin;
 });
}
export function proposePdfNoLinkUnderline(source:PdfEvidence,review:ImportEvidence,nodes:readonly ResumeNode[]):{count:number;underlineLinks:false}|undefined {
 if(review.format!=="pdf"||!source.visualEvidence||source.warnings.some(w=>/link|annotation|rotated_text_order/u.test(w.code)))return;
 const expected:string[]=[];
 if(source.visualEvidence.pages.length!==source.pages.length)return;
 for(const page of source.pages){
   const visual=source.visualEvidence.pages.filter(v=>v.page===page.page);
   if(page.rotation||visual.length!==1||!visual[0].complete||!visual[0].verifiedBorderlessLinks)return;
   const annotations=visual[0].verifiedBorderlessLinks;
   const sourceLinks=source.evidence.rows.filter(r=>r.page===page.page).flatMap(r=>r.runs.filter(x=>x.link).map(x=>({row:r,run:x})));
   if(annotations.length!==sourceLinks.length)return;
   const claimed=new Set<number>();
   for(const {row,run} of sourceLinks){
     const geometry=page.rows.find(r=>r.sourceId===row.sourceId),href=run.link!.href;
     if(!geometry||run.link!.evidence!=="exact-annotation-span")return;
     const matching=annotations.map((a,i)=>({a,i})).filter(({a,i})=>!claimed.has(i)&&a.href===href&&a.text===run.text&&a.bbox[0]>=geometry.bbox[0]-1.25&&a.bbox[2]<=geometry.bbox[2]+1.25&&a.bbox[1]<=geometry.bbox[3]&&a.bbox[3]>=geometry.bbox[3]);
     if(matching.length!==1||!noNearbyPaint(visual[0],matching[0].a))return;
     claimed.add(matching[0].i);expected.push(linkKey(href,run.text));
   }
 }
 if(!expected.length)return;
 const reviewed:string[]=[],visible:string[]=[];
 for(const row of review.rows)for(const run of row.runs)if(run.link){if(run.link.evidence!=="exact-annotation-span"||run.underline)return;reviewed.push(linkKey(run.link.href,run.text));}
 function visit(rows:readonly ResumeNode[]){for(const node of rows){if(node.hidden)continue;for(const run of node.richText??[])if(run.href){if(run.underline)visible.push("explicit-underline");visible.push(linkKey(run.href,run.text));}visit(node.children??[]);}}visit(nodes);
 const signature=JSON.stringify(expected.sort());if(signature!==JSON.stringify(visible.sort())||signature!==JSON.stringify(reviewed.sort()))return;
 return {count:expected.length,underlineLinks:false};
}
