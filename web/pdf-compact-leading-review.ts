import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import type {ResumeDesign,ResumeNode} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import {exactBundledPdfFace,type PdfFontEvidence} from "./pdf-font-review.ts";
import type {ParagraphMetric} from "./Preview.tsx";
import {proposePdfSideInsets} from "./pdf-side-insets-review.ts";
import type {DatePair} from "./pdf-role-date-review.ts";
export type CompactLeading={firstId:string;secondId:string;firstLineHeight:number;secondLineHeight:number;sourcePitch:number;candidatePitch:number};
const round=(v:number)=>Math.round(v*10000)/10000;
export function proposeCompactSourceLeading(source:PdfFontEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],metrics:readonly ParagraphMetric[],dates:readonly DatePair[],design:Partial<ResumeDesign>):CompactLeading|undefined{
 if(source.pages.length!==1||design.layout||design.flowPlan||source.pages[0].rotation)return;
 if(source.warnings.some(w=>w.page===source.pages[0].page&&w.code==="multi_column_reading_order_requires_review")&&!proposePdfSideInsets(source,review,dates,design.paper))return;
 const [a,b]=source.evidence.rows;const [ra,rb]=review.rows;const [ma,mb]=metrics;const [na,nb]=nodes;
 if(!a||!b||!ra||!rb||!ma||!mb||!na||!nb||a.sourceId!==ra.sourceId||b.sourceId!==rb.sourceId||ra.date||rb.date||!ma.singleLine||!mb.singleLine||ma.id!==na.id||mb.id!==nb.id||na.children?.length||nb.children?.length)return;
 const verified=(original:typeof a,row:typeof ra,node:ResumeNode)=>{
  if(JSON.stringify(original.runs)!==JSON.stringify(row.runs)||row.runs.some(run=>run.link||run.bold||run.italic||run.underline||run.strike)||node.text!==row.runs.map(r=>r.text).join(""))return false;
  const p=provenance.filter(x=>x.sourceId===row.sourceId&&x.page===row.page),name=source.observedFaceNames?.[row.sourceId],f=resolvePdfReviewedFace(source,[row.sourceId],name,node.typography?.font);
  return p.length===1&&p[0].blockId===node.id&&!!f&&node.typography?.font===f.font&&node.typography.weight===f.weight&&!!node.typography.italic===f.italic;
 };
 if(!verified(a,ra,na)||!verified(b,rb,nb))return;
 const page=source.pages[0],ga=page.rows.find(g=>g.sourceId===a.sourceId),gb=page.rows.find(g=>g.sourceId===b.sourceId);
 const sa=ga?.measuredSizePt,sb=gb?.measuredSizePt;if(!sa||!sb||!ga||!gb||sa<sb*1.2||Math.abs(ga.bbox[0]-gb.bbox[0])>.75||na.typography?.size!==sa||nb.typography?.size!==sb||!ma.lineHeightPt||!mb.lineHeightPt||Math.abs((ma.sizePt??0)-sa)>.1||Math.abs((mb.sizePt??0)-sb)>.1)return;
 if(Math.abs(ma.height-ma.lineHeightPt)>.25||Math.abs(mb.height-mb.lineHeightPt)>.25||Math.abs(mb.top-ma.top-ma.height-mb.marginBefore)>.25)return;
 const sourcePitch=gb.bbox[3]-ga.bbox[3],candidatePitch=mb.baseline-ma.baseline;
 if(sourcePitch<sb*.95||sourcePitch>=sa||candidatePitch<=sourcePitch+.3)return;
 const intrinsic=candidatePitch-mb.marginBefore,need=2*(intrinsic-sourcePitch),ea=Math.max(0,ma.lineHeightPt-sa),eb=Math.max(0,mb.lineHeightPt-sb),available=ea+eb;
 if(available<=0||need<=0)return;
 const ratio=Math.min(1,need/available),firstLineHeight=round(Math.max(1,(ma.lineHeightPt-ea*ratio)/sa)),secondLineHeight=round(Math.max(1,(mb.lineHeightPt-eb*ratio)/sb));
 return {firstId:na.id,secondId:nb.id,firstLineHeight,secondLineHeight,sourcePitch,candidatePitch};
}
export function applyCompactSourceLeading(nodes:readonly ResumeNode[],proposal:CompactLeading):ResumeNode[]{return nodes.map(n=>n.id===proposal.firstId?{...n,typography:{...n.typography,lineHeight:proposal.firstLineHeight}}:n.id===proposal.secondId?{...n,typography:{...n.typography,lineHeight:proposal.secondLineHeight,spaceBefore:0}}:n);}
export function validateCompactSourceLeading(proposal:CompactLeading,after:readonly ParagraphMetric[]):boolean{
 const [a,b]=after;if(!a||!b||a.id!==proposal.firstId||b.id!==proposal.secondId||!a.singleLine||!b.singleLine||a.inkDescentPt===undefined||b.inkAscentPt===undefined)return false;
 const pitch=b.baseline-a.baseline;
 return Number.isFinite(pitch)&&Math.abs(pitch-proposal.sourcePitch)+.25<Math.abs(proposal.candidatePitch-proposal.sourcePitch)&&b.baseline-b.inkAscentPt>=a.baseline+a.inkDescentPt-.1;
}
