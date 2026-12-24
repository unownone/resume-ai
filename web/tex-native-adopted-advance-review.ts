import {planAdoptedTexLinkedBullet} from "../packages/word/tex-linked-bullet.ts";
import type {RegionParagraphMetric} from "./Preview.tsx";
import {planAdoptedTexSentenceGaps,texSentenceGapModel} from "../packages/word/tex-sentence-gaps.ts";
import type {NativeTexSentenceGapRow} from "../packages/domain/flow-layout.ts";
import {stageImport,type ImportEvidence} from "../server/import-evidence.ts";
import type {ResumeNode,ResumeDesign,RichTextRun} from "../packages/domain/types.ts";
import {applicableNativeAdvanceWitnesses,nativeDisplayDocumentSha256,firstDisplayNodeSha256,type NativeAdvanceWitnesses,type NativeAdvanceRow,type NativeSourceTitleAdvanceRow,type NativeTexGlueRow,nativeTexGlueWidthPt,nativeAdoptedBulletWidthPt,nativeAdoptedMarkedWidthPt} from "../packages/domain/flow-layout.ts";
import {loadNativeAdvanceFace,nativeAdvanceVersion,planNativeAdvanceFragments,planNativeSourceTitleAdvance,adoptedNaturalBulletCrossesWidth,adoptedNaturalBulletStableWidth} from "../packages/word/native-advance.ts";
import {planAdoptedTexMarkedRagged,texMarkedRaggedModel} from "../packages/word/tex-marked-ragged.ts";
import {modelAdoptedTexFirstpass,texFirstpassModel} from "../packages/word/tex-firstpass-glue.ts";
import {nativeAdoptedBoldTitleFits} from "../packages/word/native-leading.ts";
import {planReviewedNativeBlank} from "../packages/word/native-space-planner.ts";
import {matchesReviewedTexSourceFace} from "./historical-font-review.ts";
import type {TexTypographySource,TexTypographyProposal} from "./tex-typography-review.ts";
type Ref={sourceId:string;blockId:string;page?:number};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const exactRuns=(runs:readonly RichTextRun[]|undefined)=>runs?.map(r=>({text:r.text,color:r.color,href:r.href,underline:r.underline,bold:r.bold,italic:r.italic,strike:r.strike,sizePt:r.sizePt,spacePt:r.spacePt}));
const flat=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>[n,...flat(n.children??[])]);

/** Authored TeX is not source PDF glyph evidence. After explicit typography
 * review, offer only the adopted, pinned face's *natural* fractional-size
 * advances for an independent Word consent. No original font-version claim,
 * source raster fitting, PDF reference, or font reconstruction. A separately
 * selected marked paragraph preview may recompute the same literal model and
 * independently verify its actual loaded DOM word positions. The same bounded signed-twip planner independently verifies
 * glyph IDs/offsets and the actual selected font asset before transport. */
export async function reviewTexNativeAdoptedAdvances(source:TexTypographySource,review:ImportEvidence,refs:readonly Ref[],nodes:readonly ResumeNode[],design:Partial<ResumeDesign>,approvedTypography:TexTypographyProposal,approvedHistoricalAlias?:string,fetcher?:(asset:string,init?:RequestInit)=>Promise<Response>,metrics:readonly RegionParagraphMetric[]=[]):Promise<NativeAdvanceWitnesses|undefined>{
 if(review.format!=="latex"||!equal(source.evidence,review)||design.layout||design.nativeAdvanceWitnesses)return;
 const staged=stageImport(review),clean=(rs:readonly Ref[])=>rs.map(({sourceId,blockId,page})=>({sourceId,blockId,page}));
 if(!equal(clean(staged.provenance),clean(refs)))return;
 const byId=new Map(flat(nodes).map(n=>[n.id,n])),canonical=new Map(flat(staged.children).map(n=>[n.id,n]));
 // The first two roots may receive an independently reviewed native title
 // baseline later in this same import. Do not offer lexical splitting there,
 // even before that consent is selected. Likewise exclude already reviewed
 // compact leads and native mixed-row neighbor anchors.
 const reserved=new Set<string>(nodes.slice(0,2).map(n=>n.id));
 for(const segment of design.flowPlan??[])if(segment.mode==="columns"){
  if(segment.firstDisplayBox){reserved.add(segment.firstDisplayBox.firstId);reserved.add(segment.firstDisplayBox.nextId);}
  if(segment.thirdLeadBaseline){reserved.add(segment.thirdLeadBaseline.previousId);reserved.add(segment.thirdLeadBaseline.nextId);}
 }
 if(design.nativeDisplayBaselines){reserved.add(design.nativeDisplayBaselines.firstId);reserved.add(design.nativeDisplayBaselines.nextId);}
 const mixed=(design as Partial<ResumeDesign>&{nativeMixedBaselines?:{rows?:{blockId:string;previousId:string;nextId:string}[]}}).nativeMixedBaselines;
 if(Array.isArray(mixed?.rows))for(const r of mixed.rows)for(const id of [r.blockId,r.previousId,r.nextId])reserved.add(id);
 const rows:NativeAdvanceRow[]=[],faces=new Map<string,Awaited<ReturnType<typeof loadNativeAdvanceFace>>>();let total=0;
 for(const ref of refs){
  if(rows.length>=16||total>=512)break;
  if(reserved.has(ref.blockId))continue;
  const n=byId.get(ref.blockId),old=canonical.get(ref.blockId),t=n?.typography,
   sourceRow=review.rows.find(r=>r.sourceId===ref.sourceId),proof=source.sourceTypography[ref.sourceId],
   approved=approvedTypography.rows.find(r=>r.sourceId===ref.sourceId&&r.blockId===ref.blockId)?.typography;
  const sourceFlow=source.sourceFlow,sourceWidth=sourceFlow&&proof?.itemize&&sourceFlow.segments.some(s=>s.mode==="single"&&s.blocks.includes(ref.sourceId))?
   (sourceFlow.paper==="Letter"?612:210*72/25.4)-(sourceFlow.margins.marginLeft!+sourceFlow.margins.marginRight!)*72/25.4-proof.itemize.bodyIndentPt:undefined;
  const currentWidth=t?.size!==undefined?nativeAdoptedBulletWidthPt(nodes,design,ref.blockId,t.size):undefined;
  const adoptedBullet=n?.type==="bullet"&&sourceRow?.kind==="bullet"&&proof?.itemize&&proof.align!=="justify"&&approvedHistoricalAlias&&t?.font===approvedHistoricalAlias&&
    t.weight===400&&!t.italic&&sourceWidth!==undefined&&currentWidth!==undefined&&Math.abs(currentWidth-sourceWidth)<=.15;
  if(!n||!old||!t||!approved||!proof||!sourceRow||sourceRow.kind!=="paragraph"&&!adoptedBullet||
   n.type!=="paragraph"&&!adoptedBullet||old.type!==n.type||old.text!==n.text||sourceRow.runs.map(r=>r.text).join("")!==n.text||
   n.children?.length||n.hidden||n.dates||n.trailingDetail||n.inlineAfter||n.dividerAfter||n.style||n.listStyle&&!adoptedBullet||
   !t.font||!(t.weight===400||t.weight===700)||t.size===undefined||t.size>24||t.size<6||
   t.letterSpacing!==0||proof.letterSpacing!==0||t.underline||t.strike||t.align==="justify"||
   t.font!==approved.font||t.size!==approved.size||t.weight!==approved.weight||!!t.italic!==!!approved.italic||
   t.size!==proof.size||t.weight!==proof.weight||!!t.italic!==!!proof.italic||
   !matchesReviewedTexSourceFace(proof.font,t.font,t.weight,!!t.italic,approvedHistoricalAlias)||
   Math.round(t.size*2)/2<=t.size||n.text!==n.text.trim()||!/^[ -~]+$/u.test(n.text)||/ {2,}/u.test(n.text)||n.text.length>2000||
   !n.richText?.length||n.richText.some(r=>r.href||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||
   sourceRow.runs.some(r=>r.link||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||
   n.richText.map(r=>r.text).join("")!==n.text)continue;
  const family={family:t.font,weight:t.weight as 400|700,italic:!!t.italic},key=JSON.stringify(family);
  if(!faces.has(key))faces.set(key,await loadNativeAdvanceFace(family,fetcher));
  const verified=faces.get(key),version=verified&&nativeAdvanceVersion(verified);if(!verified||!version)continue;
  const natural=(text:string)=>{
   const shaped=verified.font.layout(text,{},"latn",null,"ltr");
   if(shaped.glyphs.some(g=>!g.id)||shaped.positions.some(p=>p.yAdvance!==0||p.yOffset!==0))return NaN;
   return shaped.positions.reduce((sum,p)=>sum+p.xAdvance,0)*t.size!/verified.font.unitsPerEm;
  };
  const tokens:NativeAdvanceRow["tokens"]=[];
  for(const match of n.text.matchAll(/[^ ]+ (?=\S)/gu)){
   const width=natural(match[0].slice(0,-1)),advance=natural(match[0]);
   if(!Number.isFinite(width)||!Number.isFinite(advance)||width<=0||advance<=width){tokens.length=0;break;}
   tokens.push({start:match.index!,end:match.index!+match[0].length,sourceWidthPt:width,sourceAdvancePt:advance});
  }
  if(!tokens.length||tokens.length>128||tokens.length+total>512)continue;
  const row:NativeAdvanceRow={blockId:n.id,blockSha256:firstDisplayNodeSha256(n),font:t.font,weight:family.weight,italic:family.italic,sizePt:t.size,assetSha256:verified.identity.sha256,version,tokens,...(adoptedBullet?{adoptedListWidthPt:sourceWidth!}:{})};
  const correction=planNativeAdvanceFragments(n.text,row,verified);
  if(!correction||adoptedBullet&&!adoptedNaturalBulletCrossesWidth(n.text,t.size,sourceWidth!,verified)&&
     !adoptedNaturalBulletStableWidth(n.text,t.size,sourceWidth!,verified,correction.fragments))continue;
  const plainBodyWidth=sourceFlow&&proof.literalPlainRagged&&approvedHistoricalAlias===t.font&&t.weight===400&&!t.italic&&design.paper===sourceFlow.paper
    ?(sourceFlow.paper==="Letter"?612:210*72/25.4)-(sourceFlow.margins.marginLeft!+sourceFlow.margins.marginRight!)*72/25.4:undefined;
  const plainWidth=adoptedBullet?sourceWidth:plainBodyWidth;
  const currentPlain=plainBodyWidth!==undefined?nativeAdoptedMarkedWidthPt(nodes,design,n.id):undefined;
  if(plainBodyWidth!==undefined&&plainWidth!==undefined&&currentPlain!==undefined&&Math.abs(plainBodyWidth-currentPlain)<=.15&&
    sourceFlow?.segments.some(s=>s.mode==="single"&&s.blocks.includes(ref.sourceId)))row.plainRaggedWidthPt=plainWidth;
  rows.push(row);total+=tokens.length;
 }
 const glueRows:NativeTexGlueRow[]=[];
 // Source parser independently proved the literal standard minipage/list,
 // adopted its typography and physical column geometry. Only first-pass
 // plain right-column bullets with real static face glue are modeled.
 const flow=source.sourceFlow;
 if(flow&&approvedHistoricalAlias&&design.flowPlan){
  const body=(flow.paper==="Letter"?612:210*72/25.4)-(flow.margins.marginLeft!+flow.margins.marginRight!)*72/25.4;
  for(const ref of refs){
   if(glueRows.length>=4)break;
   if(reserved.has(ref.blockId)||rows.some(r=>r.blockId===ref.blockId))continue;
   const n=byId.get(ref.blockId),old=canonical.get(ref.blockId),t=n?.typography,proof=source.sourceTypography[ref.sourceId],
     sourceRow=review.rows.find(r=>r.sourceId===ref.sourceId),approved=approvedTypography.rows.find(r=>r.sourceId===ref.sourceId&&r.blockId===ref.blockId)?.typography,
     region=flow.segments.find(s=>s.mode==="columns"&&s.right.includes(ref.sourceId));
   if(!n||!old||!t||!approved||!proof?.itemize||proof.align!=="justify"||!sourceRow||sourceRow.kind!=="bullet"||n.type!=="bullet"||old.type!==n.type||old.text!==n.text||
      sourceRow.runs.map(r=>r.text).join("")!==n.text||n.children?.length||n.hidden||n.dates||n.trailingDetail||n.inlineAfter||n.dividerAfter||n.style||
      t.align!=="justify"||t.font!==approvedHistoricalAlias||t.font!==approved.font||t.size!==approved.size||t.size!==proof.size||
      t.weight!==400||approved.weight!==400||proof.weight!==400||t.italic||approved.italic||proof.italic||t.underline||t.strike||t.letterSpacing!==0||proof.letterSpacing!==0||
      !region||region.mode!=="columns"||t.size===undefined||
      !matchesReviewedTexSourceFace(proof.font,t.font,400,false,approvedHistoricalAlias)||!n.richText?.length||
      n.richText.some(r=>r.href||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||
      sourceRow.runs.some(r=>r.link||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||
      n.richText.map(r=>r.text).join("")!==n.text)continue;
   const width=(body-region.gutterPt-(region.rightEndInsetPt??0))*(1-region.leftFraction)-proof.itemize.bodyIndentPt,
     current=nativeTexGlueWidthPt(nodes,design,n.id,t.size);
   if(current===undefined||!Number.isFinite(width)||Math.abs(current-width)>.15)continue;
   const family={family:t.font,weight:400 as const,italic:false},key=JSON.stringify(family);
   if(!faces.has(key))faces.set(key,await loadNativeAdvanceFace(family,fetcher));
   const verified=faces.get(key),version=verified&&nativeAdvanceVersion(verified);if(!verified||!version)continue;
   const model=modelAdoptedTexFirstpass(n.text,t.size,width,verified);if(!model)continue;
   // Every proposed physical blank must be transportable by the same
   // independently shape-verified native planner; never persist a partial.
   const style={...family,sizePt:t.size,trackingPt:0};
   if(!model.runs.every((r,i)=>r.spacePt===undefined||!!planReviewedNativeBlank({
    previousWord:model.runs[i-1]?.text??"",nextWord:model.runs[i+1]?.text??"",spacePt:r.spacePt,previous:style,blank:style,next:style},verified)))continue;
   glueRows.push({blockId:n.id,blockSha256:firstDisplayNodeSha256(n),font:t.font,weight:400,italic:false,sizePt:t.size,assetSha256:verified.identity.sha256,version,widthPt:width});
  }
 }
 const markedRows:NativeTexGlueRow[]=[];
 if(flow&&approvedHistoricalAlias&&design.flowPlan&&source.sourceDesign?.linkStyle?.underlineLinks===false&&design.typography?.underlineLinks===false){
  const width=(flow.paper==="Letter"?612:210*72/25.4)-(flow.margins.marginLeft!+flow.margins.marginRight!)*72/25.4;
  for(const ref of refs){
   if(markedRows.length>=4)break;
   if(reserved.has(ref.blockId)||rows.some(r=>r.blockId===ref.blockId)||glueRows.some(r=>r.blockId===ref.blockId))continue;
   const n=byId.get(ref.blockId),old=canonical.get(ref.blockId),t=n?.typography,proof=source.sourceTypography[ref.sourceId],
     sourceRow=review.rows.find(r=>r.sourceId===ref.sourceId),approved=approvedTypography.rows.find(r=>r.sourceId===ref.sourceId&&r.blockId===ref.blockId)?.typography;
   const current=nativeAdoptedMarkedWidthPt(nodes,design,ref.blockId);
   if(!n||!old||!t||!approved||!proof?.literalRaggedMarked||!sourceRow||sourceRow.kind!=="paragraph"||n.type!=="paragraph"||old.type!==n.type||
    old.text!==n.text||!equal(exactRuns(old.richText),exactRuns(n.richText))||n.children?.length||n.hidden||n.dates||n.trailingDetail||n.inlineAfter||n.dividerAfter||n.style||n.listStyle||
    t.font!==approvedHistoricalAlias||t.font!==approved.font||t.size!==approved.size||t.size!==proof.size||t.weight!==400||t.italic||t.underline||t.strike||t.letterSpacing!==0||
    (t.align??design.align??"left")!=="left"||!flow.segments.some(s=>s.mode==="single"&&s.blocks.includes(ref.sourceId))||current===undefined||Math.abs(width-current)>.15||
    !matchesReviewedTexSourceFace(proof.font,t.font,400,false,approvedHistoricalAlias)||!n.richText?.length||t.size===undefined)continue;
   const family={family:t.font,weight:400 as const,italic:false},key=JSON.stringify(family);
   if(!faces.has(key))faces.set(key,await loadNativeAdvanceFace(family,fetcher));
   const face=faces.get(key),version=face&&nativeAdvanceVersion(face);if(!face||!version)continue;
   const row:NativeTexGlueRow={blockId:n.id,blockSha256:firstDisplayNodeSha256(n),font:t.font,weight:400,italic:false,sizePt:t.size,assetSha256:face.identity.sha256,version,widthPt:width};
   if(planAdoptedTexMarkedRagged(n.richText,row,face))markedRows.push(row);
  }
 }
 // The source literal bold title and exact chosen licensed static face
 // independently establish natural advances at the authored fractional
 // size. The measured one-line paper proof excludes wrapped or substituted
 // titles and verifies the separate date cell, but never determines spacing.
 const titleRows:NativeSourceTitleAdvanceRow[]=[];
 if(flow&&approvedHistoricalAlias&&design.flowPlan&&metrics.length){
  const body=(flow.paper==="Letter"?612:210*72/25.4)-(flow.margins.marginLeft!+flow.margins.marginRight!)*72/25.4;
  const currentBody=(design.paper==="Letter"?612:210*72/25.4)-((design.marginLeft??design.margin??16)+(design.marginRight??design.margin??16))*72/25.4;
  for(const ref of refs){
   if(design.paper!==flow.paper||Math.abs(body-currentBody)>.15)break;
   if(titleRows.length>=12||total>=512)break;
   if(reserved.has(ref.blockId)||rows.some(r=>r.blockId===ref.blockId))continue;
   const n=byId.get(ref.blockId),old=canonical.get(ref.blockId),t=n?.typography,proof=source.sourceTypography[ref.sourceId],sr=review.rows.find(r=>r.sourceId===ref.sourceId),
    approved=approvedTypography.rows.find(r=>r.sourceId===ref.sourceId&&r.blockId===ref.blockId)?.typography,
    segment=flow.segments.findIndex(s=>s.mode==="single"&&s.blocks.includes(ref.sourceId));
   if(!n||!old||!t||!proof||!sr||!approved||segment<1||n.hidden||!["section","role","paragraph"].includes(n.type)||n.type!==old.type||
     old.text!==n.text||old.dates!==n.dates||!equal(exactRuns(old.richText),exactRuns(n.richText))||
     sr.runs.map(x=>x.text).join("")!==n.text||sr.runs.some(r=>r.bold!==true||r.link||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||
     n.trailingDetail||n.inlineAfter||n.style||n.listStyle||n.dividerAfter&&n.type!=="section"||
     t.font!==approvedHistoricalAlias||t.font!==approved.font||t.size!==approved.size||t.size!==proof.size||t.size===undefined||
     t.weight!==700||proof.weight!==700||approved.weight!==700||t.italic||proof.italic||approved.italic||t.underline||t.strike||t.tabWidth!==undefined||
     t.letterSpacing!==0||proof.letterSpacing!==0||(t.align??design.align??"left")!=="left"||
     !matchesReviewedTexSourceFace(proof.font,t.font,700,false,approvedHistoricalAlias)||
     !n.richText?.length||n.richText.some(r=>r.bold!==true||r.href||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||!nativeAdoptedBoldTitleFits(n,design,body))continue;
   const m=metrics.find(x=>x.id===n.id),ink=m?.nativeAuthoredInk,b=ink?.filter(x=>x.part==="body"),dates=ink?.filter(x=>x.part==="date");
   if(!m||m.segment!==segment||m.region!=="main"||m.lines!==1||m.lineCount!==1||!b?.length||b.map(x=>x.text).join("")!==n.text||
     b.some(x=>x.face.font!==t.font||x.face.weight!==700||x.face.italic||Math.abs(x.sizePt-t.size!)>.005||!x.paint||x.paint.underline||x.paint.href||x.paint.color!==t.color||!Number.isFinite(x.ascentPt)||x.ascentPt<=0||!Number.isFinite(x.descentPt)||x.descentPt<0)||
     ink!.some(x=>x.part==="detail"))continue;
   if(n.dates){
    const date=design.typography?.date,p=proof.date;
    if(!Number.isFinite(m.dateBaselinePt)||Math.abs(m.dateBaselinePt!-m.baseline)>.05||n.type!=="role"||sr.date?.basis!=="explicit-field"||sr.date.text!==n.dates||!p||!date||date.font!==t.font||date.size!==t.size||!date.italic||!p.italic||p.size!==date.size||!matchesReviewedTexSourceFace(p.font,date.font,400,true,approvedHistoricalAlias)||
      !dates?.length||dates.map(x=>x.text).join("")!==n.dates||dates.some(x=>x.face.font!==date.font||x.face.weight!==400||!x.face.italic||Math.abs(x.sizePt-date.size!)>.005||!x.paint||x.paint.color!==date.color||x.paint.underline||x.paint.href))continue;
   }else if(dates?.length)continue;
   const family={family:t.font,weight:700 as const,italic:false},key=JSON.stringify(family);
   if(!faces.has(key))faces.set(key,await loadNativeAdvanceFace(family,fetcher));
   const face=faces.get(key),version=face&&nativeAdvanceVersion(face);if(!face||!version)continue;
   const natural=(text:string)=>{const shaped=face.font.layout(text,{},"latn",null,"ltr");if(shaped.glyphs.some(g=>!g.id)||shaped.positions.some(p=>p.yAdvance!==0||p.yOffset!==0))return NaN;return shaped.positions.reduce((sum,p)=>sum+p.xAdvance,0)*t.size!/face.font.unitsPerEm;};
   const tokens=[...n.text.matchAll(/[^ ]+ (?=\S)/gu)].map(x=>({start:x.index!,end:x.index!+x[0].length,sourceWidthPt:natural(x[0].slice(0,-1)),sourceAdvancePt:natural(x[0])}));
   if(!tokens.length||tokens.length>24||tokens.length+total>512)continue;
   const row:NativeSourceTitleAdvanceRow={blockId:n.id,blockSha256:firstDisplayNodeSha256(n),font:t.font,weight:700,italic:false,sizePt:t.size,assetSha256:face.identity.sha256,version,tokens,tailWidthPt:natural(n.text.slice(tokens.at(-1)!.end))};
   if(!planNativeSourceTitleAdvance(n.text,row,face,body,true))continue;
   titleRows.push(row);total+=tokens.length;
  }
 }
 const linkedRows:NativeTexGlueRow[]=[];
 if(flow&&approvedHistoricalAlias&&design.flowPlan&&metrics.length&&source.sourceDesign?.linkStyle?.underlineLinks===false&&design.typography?.underlineLinks===false){
  const width=(flow.paper==="Letter"?612:210*72/25.4)-(flow.margins.marginLeft!+flow.margins.marginRight!)*72/25.4;
  for(const ref of refs){
   if(linkedRows.length>=4)break;
   if(reserved.has(ref.blockId)||[...rows,...glueRows,...markedRows].some(r=>r.blockId===ref.blockId))continue;
   const n=byId.get(ref.blockId),old=canonical.get(ref.blockId),t=n?.typography,proof=source.sourceTypography[ref.sourceId],
     sr=review.rows.find(r=>r.sourceId===ref.sourceId),approved=approvedTypography.rows.find(r=>r.sourceId===ref.sourceId&&r.blockId===ref.blockId)?.typography,
     segment=flow.segments.findIndex(s=>s.mode==="single"&&s.blocks.includes(ref.sourceId)),m=metrics.filter(x=>x.id===ref.blockId);
   if(!n||!old||!t||!proof?.literalLinkedBullet||!proof.itemize||!sr||!approved||segment<1||m.length!==1||n.type!=="bullet"||sr.kind!=="bullet"||old.type!==n.type||
      old.text!==n.text||!equal(exactRuns(old.richText),exactRuns(n.richText))||n.children?.length||n.hidden||n.dates||n.trailingDetail||n.inlineAfter||n.dividerAfter||n.style||n.listStyle||
      t.font!==approvedHistoricalAlias||t.font!==approved.font||t.size!==approved.size||t.size!==proof.size||t.size===undefined||t.weight!==400||proof.weight!==400||t.italic||proof.italic||t.underline||t.strike||t.letterSpacing!==0||proof.letterSpacing!==0||
      (t.align??design.align??"left")!=="left"||!matchesReviewedTexSourceFace(proof.font,t.font,400,false,approvedHistoricalAlias)||
      sr.runs.some(r=>r.link&&r.link.evidence!=="explicit-source"||r.bold||r.italic||r.underline||r.strike||r.sizePt!==undefined||r.spacePt!==undefined)||
      !n.richText?.length||n.richText.some(r=>r.bold||r.italic||r.underline||r.strike||r.sizePt!==undefined||r.spacePt!==undefined))continue;
   const currentWidth=nativeAdoptedBulletWidthPt(nodes,design,n.id,t.size),authoredWidth=width-proof.itemize.bodyIndentPt,metric=m[0],ink=metric.nativeAuthoredInk,marker=metric.markerGlyph;
   if(currentWidth===undefined||Math.abs(authoredWidth-currentWidth)>.15||metric.segment!==segment||metric.region!=="main"||metric.lines!==1||metric.lineCount!==1||
     !ink?.length||!marker||marker.glyph!=="•"||marker.font!==t.font||marker.weight!==400||marker.italic||Math.abs(marker.sizePt-t.size)>.02)continue;
   // Verify the measured standard list marker's opted-in physical indent
   // and the exact selected source words, paint and links in the real DOM.
   let list:ResumeNode|undefined;
   for(const parent of flat(nodes))if(parent.type==="list"&&parent.children?.some(c=>c.id===n.id))list=parent;
   if(!list?.listStyle||list.listStyle.marker!=="bullet"||Math.abs((list.listStyle.indent??NaN)*t.size-proof.itemize.bodyIndentPt)>.01||
     Math.abs((list.listStyle.markerInset??NaN)+marker.widthPt+proof.itemize.labelGapPt-proof.itemize.bodyIndentPt)>.03)continue;
   const marks=(rs:readonly {text:string;color?:string;href?:string;underline?:boolean}[])=>rs.flatMap(r=>Array.from(r.text,c=>({c,color:r.color??t.color??"#000000",href:r.href??null,underline:!!r.underline})));
   const expected=marks(n.richText),sourcePaint=marks(sr.runs.map(r=>({...r,href:r.link?.href})));
   if(!equal(expected,sourcePaint)||ink.some(r=>r.part!=="body"||r.face.font!==t.font||r.face.weight!==400||r.face.italic||Math.abs(r.sizePt-t.size!)>.02||!r.paint||r.paint.underline||!Number.isFinite(r.ascentPt)||r.ascentPt<=0||!Number.isFinite(r.descentPt)||r.descentPt<0)||
     !equal(expected,marks(ink.map(r=>({text:r.text,...r.paint!})))))continue;
   const family={family:t.font,weight:400 as const,italic:false},key=JSON.stringify(family);
   if(!faces.has(key))faces.set(key,await loadNativeAdvanceFace(family,fetcher));
   const face=faces.get(key),version=face&&nativeAdvanceVersion(face);if(!face||!version)continue;
   const row:NativeTexGlueRow={blockId:n.id,blockSha256:firstDisplayNodeSha256(n),font:t.font,weight:400,italic:false,sizePt:t.size,assetSha256:face.identity.sha256,version,widthPt:authoredWidth};
   if(planAdoptedTexLinkedBullet(n,row,face))linkedRows.push(row);
  }
 }
 const sentenceRows:NativeTexSentenceGapRow[]=[];
 if(flow&&approvedHistoricalAlias&&design.flowPlan){
  const sourceWidth=(flow.paper==="Letter"?612:210*72/25.4)-(flow.margins.marginLeft!+flow.margins.marginRight!)*72/25.4;
  for(const natural of rows){
   if(sentenceRows.length>=4)break;
   const ref=refs.find(r=>r.blockId===natural.blockId),node=byId.get(natural.blockId),proof=ref&&source.sourceTypography[ref.sourceId],current=ref&&nativeAdoptedMarkedWidthPt(nodes,design,natural.blockId);
   if(!ref||!node||node.type!=="paragraph"||!node.richText?.length||!proof?.literalSentenceSpaces?.length||natural.font!==approvedHistoricalAlias||natural.weight!==400||natural.italic||
    design.paper!==flow.paper||current===undefined||Math.abs(current-sourceWidth)>.15||!flow.segments.some(s=>s.mode==="single"&&s.blocks.includes(ref.sourceId))||
    !matchesReviewedTexSourceFace(proof.font,natural.font,400,false,approvedHistoricalAlias))continue;
   const family={family:natural.font,weight:400 as const,italic:false},face=faces.get(JSON.stringify(family));
   const row:NativeTexSentenceGapRow={blockId:natural.blockId,blockSha256:natural.blockSha256,font:natural.font,sizePt:natural.sizePt,assetSha256:natural.assetSha256,version:natural.version,widthPt:sourceWidth,offsets:proof.literalSentenceSpaces};
   if(face&&planAdoptedTexSentenceGaps(node.richText,row,face)&&row.offsets.every(at=>natural.tokens.some(t=>t.end===at+1)))sentenceRows.push(row);
  }
 }
 if(!rows.length&&!glueRows.length&&!markedRows.length&&!titleRows.length&&!linkedRows.length)return;
 const witness:NativeAdvanceWitnesses={basis:"reviewed-adopted-font",documentSha256:nativeDisplayDocumentSha256(design,nodes),rows,...(linkedRows.length?{texLinkedBullets:linkedRows}:{}),...(sentenceRows.length?{texSentenceGaps:{model:texSentenceGapModel,rows:sentenceRows}}:{}),...(titleRows.length?{titleRows}:{}),...(glueRows.length?{texGlue:{model:texFirstpassModel,rows:glueRows}}:{}),...(markedRows.length?{texMarkedGlue:{model:texMarkedRaggedModel,rows:markedRows,preview:true}}:{})};
 return applicableNativeAdvanceWitnesses({children:nodes,design:{...design,nativeAdvanceWitnesses:witness}})?witness:undefined;
}
