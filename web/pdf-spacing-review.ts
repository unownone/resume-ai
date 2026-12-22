import type { ImportEvidence } from "../server/import-evidence.ts";
import type { ResumeNode } from "../packages/domain/types.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";

/** Physical points, from an unscaled candidate sheet after font layout. */
export type ParagraphMetric={id:string;text:string;top:number;left:number;height:number;lineHeight:number;size:number;marginTop:number;face:string;region:number};
export type SpacingProposal={sourceId:string;blockId:string;page:number;sourcePitch:number;candidatePitch:number;spaceBefore:number};
type Provenance={sourceId:string;blockId:string;page?:number};
const close=(a:number,b:number,tolerance=.2)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance;
const sameRuns=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const text=(row:ImportEvidence["rows"][number])=>row.runs.map(run=>run.text).join("");
export function proposePdfSpacing(source:PdfEvidence&{observedFaceNames?:Record<string,string>},review:ImportEvidence,provenance:readonly Provenance[],children:readonly ResumeNode[],metrics:readonly ParagraphMetric[]):SpacingProposal[]{
 if(review.format!=="pdf")return [];
 const out:SpacingProposal[]=[];
 // Limit to adjacent independent paragraph leaves; no hierarchy, dates,
 // reflowed source rows, non-horizontal text, or unverified column crossings.
 for(const [i,a] of review.rows.entries()){
  const b=review.rows[i+1];if(!b||a.kind!=="paragraph"||b.kind!=="paragraph"||a.date||b.date||a.page===undefined||a.page!==b.page)continue;
  const j=source.evidence.rows.findIndex(row=>row.sourceId===a.sourceId),oa=source.evidence.rows[j],ob=source.evidence.rows[j+1];
  if(!oa||!ob||ob.sourceId!==b.sourceId||oa.page!==a.page||ob.page!==b.page||!sameRuns(oa.runs,a.runs)||!sameRuns(ob.runs,b.runs))continue;
  const sourceFace=source.observedFaceNames?.[a.sourceId]??oa.observedFont;
  if(!sourceFace||sourceFace!==(source.observedFaceNames?.[b.sourceId]??ob.observedFont))continue;
  const page=source.pages.find(p=>p.page===a.page);if(!page||page.rotation||source.warnings.some(w=>w.page===page.page&&w.code==="rotated_text_order_unverified"))continue;
  const ga=page.rows.find(r=>r.sourceId===a.sourceId),gb=page.rows.find(r=>r.sourceId===b.sourceId);
  if(!ga||!gb||ga.measuredSizePt===undefined||gb.measuredSizePt!==ga.measuredSizePt)continue;
  const [left,top,right,baseline]=ga.bbox,[left2,top2,right2,baseline2]=gb.bbox;
  const size=ga.measuredSizePt,pitch=baseline2-baseline;
  if(![left,top,right,baseline,left2,top2,right2,baseline2,size].every(Number.isFinite)||size<6||size>24||
    left<0||left2<0||left>page.widthPt*.25||!close(left,left2,.75)||right<=left||right2<=left2||right>page.widthPt+.75||right2>page.widthPt+.75||
    top<0||top2<0||baseline2>page.heightPt||pitch<size*.95||pitch>size*3||
    page.rows.some(r=>r!==ga&&r!==gb&&Math.min(Math.abs(r.bbox[3]-baseline),Math.abs(r.bbox[3]-baseline2))<=.75))continue;
  if(source.warnings.some(w=>w.page===page.page&&w.code==="multi_column_reading_order_requires_review")&&Math.max(right-left,right2-left2)<page.widthPt*.55)continue;
  const pa=provenance.filter(p=>p.sourceId===a.sourceId&&p.page===a.page),pb=provenance.filter(p=>p.sourceId===b.sourceId&&p.page===b.page);
  if(pa.length!==1||pb.length!==1)continue;
  const na=children.find(n=>n.id===pa[0].blockId),nb=children.find(n=>n.id===pb[0].blockId);
  if(!na||!nb||children[children.indexOf(na)+1]!==nb||na.type!=="paragraph"||nb.type!=="paragraph"||na.children?.length||nb.children?.length||na.dates||nb.dates||na.trailingDetail||nb.trailingDetail||
    na.text!==text(a)||nb.text!==text(b)||na.typography?.size!==size||nb.typography?.size!==size)continue;
  const ma=metrics.filter(m=>m.id===na.id),mb=metrics.filter(m=>m.id===nb.id);
  if(ma.length!==1||mb.length!==1)continue;
  const [x]=ma,[y]=mb;
  if(x.text!==na.text||y.text!==nb.text||x.region!==y.region||x.face!==y.face||!close(x.left,y.left,.5)||!close(x.size,size,.1)||!close(y.size,size,.1)||
    !close(x.height,x.lineHeight,.5)||!close(y.height,y.lineHeight,.5)||!close(x.height,y.height,.2)||!close(x.lineHeight,y.lineHeight,.2))continue;
  const candidatePitch=y.top-x.top;
  // Equal face/size/line heights imply equal baseline offsets. The measured top
  // delta therefore equals the baseline delta; verify margin really contributes.
  if(!close(candidatePitch,x.height+y.marginTop,.25)||!Number.isFinite(y.marginTop)||y.marginTop<0)continue;
  const before=y.marginTop+pitch-candidatePitch;
  if(!Number.isFinite(before)||before<0||before>80||close(before,y.marginTop,.25))continue;
  out.push({sourceId:b.sourceId,blockId:nb.id,page:b.page,sourcePitch:Math.round(pitch*100)/100,candidatePitch:Math.round(candidatePitch*100)/100,spaceBefore:Math.round(before*100)/100});
 }
 return out;
}
export function applyPdfSpacing(nodes:readonly ResumeNode[],proposals:readonly SpacingProposal[]):ResumeNode[]{
 const byId=new Map(proposals.map(p=>[p.blockId,p.spaceBefore]));
 return nodes.map(n=>byId.has(n.id)?{...n,typography:{...n.typography,spaceBefore:byId.get(n.id)!}}:n);
}
