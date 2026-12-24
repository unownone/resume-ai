import type {ResumeNode,ResumeDesign} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import {validatePdfFontResourceEvidence} from "./pdf-font-version.ts";
import {attachPdfContinuation,detachPdfContinuation,continuationSourceIds,groupedPdfBullet,type ContinuationPair} from "./pdf-continuation-review.ts";
import {provePdfSourceSpaces} from "./pdf-explicit-space-review.ts";
import {applicableNativeAdvanceWitnesses,nativeDisplayDocumentSha256,firstDisplayNodeSha256,nativeExplicitAdvanceBlanks,resolveEditableFlowPlan,type NativeAdvanceWitnesses,type NativeAdvanceRow,type NativeSourceTitleAdvanceRow} from "../packages/domain/flow-layout.ts";
import {loadNativeAdvanceFace,nativeAdvanceVersion,corroborateNativeAdvanceGlyphs,planNativeAdvanceFragments,planNativeSourceTitleAdvance} from "../packages/word/native-advance.ts";
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const near=(a:number,b:number,t=.025)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const text=(r:ImportEvidence["rows"][number])=>r.runs.map(x=>x.text).join("");
const flat=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>n.hidden?[]:[n,...flat(n.children??[])]);
/** Exact source PDF plain paragraphs and standard bullet bodies. The native rounding planner
 * uses original measured source lexical advances and pinned static shaping,
 * not natural editor page width or desired page count. */
export async function reviewPdfNativeAdvances(source:PdfFontEvidence,review:ImportEvidence,refs:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],pairs:readonly ContinuationPair[],design:Partial<ResumeDesign>,fetcher?:(path:string,init?:RequestInit)=>Promise<Response>):Promise<NativeAdvanceWitnesses|undefined>{
 if(review.format!=="pdf"||design.layout||design.nativeAdvanceWitnesses||pairs.length>128)return;
 const nativeDisplay=design.nativeDisplayBaselines;
 const anchored=new Set([nativeDisplay?.firstId,nativeDisplay?.nextId,nativeDisplay?.third?.blockId,nativeDisplay?.third?.followingId].filter(Boolean));
 const visible=flat(nodes),rows:NativeAdvanceRow[]=[],faces=new Map<string,Awaited<ReturnType<typeof loadNativeAdvanceFace>>>();
 let total=0;
 const parents=new Map<string,ResumeNode>();
 const walk=(ns:readonly ResumeNode[],parent?:ResumeNode)=>ns.forEach(n=>{if(parent)parents.set(n.id,parent);walk(n.children??[],n);});walk(nodes);
 const joined=new Set(pairs.flatMap(continuationSourceIds));
 const candidates=[...pairs.filter(p=>review.rows.find(r=>r.sourceId===p.firstSourceId)?.kind==="paragraph").map(pair=>({firstSourceId:pair.firstSourceId,page:pair.page,pair})),
   ...pairs.filter(p=>review.rows.find(r=>r.sourceId===p.firstSourceId)?.kind==="bullet").map(pair=>({firstSourceId:pair.firstSourceId,page:pair.page,pair})),
   ...review.rows.filter(r=>r.page!==undefined&&!joined.has(r.sourceId)&&["paragraph","bullet"].includes(r.kind)).map(r=>({firstSourceId:r.sourceId,page:r.page!,pair:undefined}))];
 for(const {firstSourceId,page,pair} of candidates){
  if(rows.length>=16||total>=512)break;
  const matches=refs.filter(r=>r.sourceId===firstSourceId&&r.page===page),r=review.rows.find(r=>r.sourceId===firstSourceId);
  if(matches.length!==1||!r||!["paragraph","bullet"].includes(r.kind)||anchored.has(matches[0].blockId))continue;
  const node=visible.find(n=>n.id===matches[0].blockId),t=node?.typography,parent=node&&parents.get(node.id),list={...parent?.listStyle,...node?.listStyle};
  const bullet=node?.type==="bullet"&&parent?.type==="list"&&list.marker==="bullet"&&typeof list.indent==="number"&&list.indent>=.3&&list.indent<=8&&typeof list.markerInset==="number"&&list.markerInset>=0&&list.markerInset<=30&&parents.get(parent.id)?.type!=="list"&&parent.children?.every(n=>n.type==="bullet"&&!n.children?.length);
  if(!node||!t||node.type!==r.kind||node.type!=="paragraph"&&!bullet||node.children?.length||node.dates||node.trailingDetail||node.inlineAfter||node.dividerAfter||
   node.style||node.listStyle&&!bullet||node.hidden||!t.font||!(t.weight===400||t.weight===700)||t.size===undefined||(t.letterSpacing??0)!==0||t.underline||t.strike||t.align==="justify"||
   node.text!==text(r)||node.text!==node.text.trim()||!/^[ -~]+$/u.test(node.text)||node.text.length>2000||
   !node.richText?.length||node.richText.some(x=>x.href||x.bold||x.italic||x.underline||x.strike||x.color||x.sizePt!==undefined||x.spacePt!==undefined&&x.text!==" ")||node.richText.map(x=>x.text).join("")!==node.text||
   Math.round(t.size*2)/2<=t.size)continue;
  const original=source.evidence.rows.find(o=>o.sourceId===firstSourceId&&o.page===page);
  if(!original)continue;
  const grouped=bullet?groupedPdfBullet(original):undefined;
  if(bullet&&!grouped)continue;
  if(pair){try{const isolated={...review,rows:[r]};if(!same(attachPdfContinuation(source,detachPdfContinuation(source,isolated,pair),pair).rows,[r]))continue;}catch{continue;}}
  else if(!same(grouped??original,r))continue;
  const ids=pair?continuationSourceIds(pair):[firstSourceId];
  if(ids.length<1||ids.length>4||new Set(ids).size!==ids.length)continue;
  const markerSkip=grouped?text(original).length-text(grouped).length:0;
  const face={family:t.font,weight:t.weight as 400|700,italic:!!t.italic},key=JSON.stringify(face);
  if(!faces.has(key))faces.set(key,await loadNativeAdvanceFace(face,fetcher));
  const exact=faces.get(key),version=exact&&nativeAdvanceVersion(exact);if(!exact||!version)continue;
  let offset=0,valid=true,reconstructed="",tokens:NativeAdvanceRow["tokens"]=[],priorResourceId:string|undefined;
  for(const [i,id] of ids.entries()){
   const row=source.evidence.rows.find(o=>o.sourceId===id&&o.page===page),proof=provePdfSourceSpaces(source,id),words=source.visualEvidence?.lexicalWords?.[id],spans=source.visualEvidence?.rows[id],
     resourceId=source.visualEvidence?.rowFontResources?.[id],resource=resourceId&&source.visualEvidence?.fontResources?.[resourceId],geometry=source.pages.find(p=>p.page===page&&!p.rotation)?.rows.find(r=>r.sourceId===id);
   const raw=row&&text(row),omit=i===0?markerSkip:0,value=raw?.slice(omit),lexical=raw&&[...raw.matchAll(/\S+/gu)];
   const shortTerminal=i>0&&i===ids.length-1&&!!raw&&!!lexical&&lexical.length<4;
   if(!row||row.runs.some(run=>run.link)||!raw||!value||!lexical||!words?.length||!spans||!resource||!geometry||geometry.measuredSizePt!==t.size||!near(words[0].leftPt,geometry.bbox[0])||!near(words.at(-1)!.rightPt,geometry.bbox[2],.5)||
    !validatePdfFontResourceEvidence(resource)||resource.page!==page||!resource.version||resource.version.version!==version||
    resource.version.headRevisionFixed!==Math.round(Number(version)*65536)||
    !same(resolvePdfReviewedFace(source,[id],resource.faceName,t.font),{font:face.family,weight:face.weight,italic:face.italic})||
    raw!==raw.trim()||/[\t\r\n]| {2,}/u.test(raw)||lexical.length!==words.length||
    (!shortTerminal&&(!proof||proof.wideSeparators?.length||proof.spaces.some(s=>s.linked)||proof.sizePt!==t.size||resource.faceName!==proof.faceName||
      proof.spaces.length!==words.length-1||!corroborateNativeAdvanceGlyphs(exact,value,resource.glyphWidths)))||
    (shortTerminal&&(priorResourceId!==resourceId||proof!==undefined))) {valid=false;break;}
   if(omit&&(words[0]?.text!=="•"||words[0]?.start!==0||words[1]?.start!==omit||!near(words[1].leftPt-words[0].leftPt,list.indent!*t.size-list.markerInset!,.05))){valid=false;break;}
   if(i){reconstructed+=" ";offset++;}
   const start=offset;
   for(const [j,w] of words.entries()){
    const match=lexical[j],end=w.start+w.text.length;
    if(!match||w.start!==match.index||w.end!==end||w.text!==match[0]||w.faceName!==resource.faceName||w.sizePt!==t.size||
      !near(w.rightPt-w.leftPt,w.widthPt,.0002)||w.widthPt<=0){valid=false;break;}
    const operator=spans.filter(s=>s.paintIndex===w.paintIndex&&s.faceName===w.faceName&&s.sizePt===w.sizePt&&s.start<=w.start&&s.end>=w.end);
    if(operator.length!==1||w.leftPt<operator[0].bbox[0]-.025||w.rightPt>operator[0].bbox[2]+.5||j>0&&(w.start!==words[j-1].end+1||raw[words[j-1].end]!==" "||w.leftPt<=words[j-1].rightPt)){valid=false;break;}
    // Literal list marker and its separator are bound to the exact source
    // but never receive lexical compensation. A short terminal row lacking
    // the full space proof is verified text/face/paint only, never adjusted.
    if(w.start<omit||shortTerminal)continue;
    const next=words[j+1],gap=proof!.spaces[j];
    if(next){if(next.start!==w.end+1||gap?.offset!==w.end||!near(next.leftPt-w.rightPt,gap.spacePt)){valid=false;break;}
     tokens.push({start:start+w.start-omit,end:start+next.start-omit,sourceWidthPt:w.widthPt,sourceAdvancePt:next.leftPt-w.leftPt});
    }
   }
   if(!valid)break;
   reconstructed+=value;offset+=value.length;priorResourceId=resourceId;
  }
  if(!valid||reconstructed!==node.text||tokens.length>128||tokens.length+total>512)continue;
  const witness:NativeAdvanceRow={blockId:node.id,blockSha256:firstDisplayNodeSha256(node),font:face.family,weight:face.weight,italic:face.italic,sizePt:t.size,assetSha256:exact.identity.sha256,version,tokens};
  const blanks=nativeExplicitAdvanceBlanks(node,witness);if(!blanks||!planNativeAdvanceFragments(node.text,witness,exact,blanks))continue;
  rows.push(witness);total+=tokens.length;
 }
 // Independent single-line bold source titles/role labels. Keep this
 // separate from body advance budget and source pitch groups; a title
 // must have exact source lexical positions and ample ordinary native width.
 const titleRows:NativeSourceTitleAdvanceRow[]=[],regions=design.flowPlan&&resolveEditableFlowPlan(nodes,design.flowPlan);
 if(regions)for(const r of review.rows){
  if(titleRows.length>=12||total>=512||r.page===undefined||joined.has(r.sourceId))continue;
  const matches=refs.filter(x=>x.sourceId===r.sourceId&&x.page===r.page),node=matches.length===1&&visible.find(n=>n.id===matches[0].blockId);
  if(!node||rows.some(x=>x.blockId===node.id)||anchored.has(node.id)||!["section","role","paragraph"].includes(node.type))continue;
  const t=node.typography,segment=regions[r.page-1],heading=node.text.trimEnd(),page=source.pages.find(p=>p.page===r.page&&!p.rotation),g=page?.rows.find(g=>g.sourceId===r.sourceId),
    original=source.evidence.rows.find(o=>o.sourceId===r.sourceId&&o.page===r.page),words=source.visualEvidence?.lexicalWords?.[r.sourceId],
    spans=source.visualEvidence?.rows[r.sourceId],resourceId=source.visualEvidence?.rowFontResources?.[r.sourceId],resource=resourceId&&source.visualEvidence?.fontResources?.[resourceId];
  if(!t?.font||t.weight!==700||t.italic||t.underline||t.strike||t.tabWidth!==undefined||(t.letterSpacing??0)!==0||(t.align??design.align??"left")!=="left"||
    t.size===undefined||t.size>18||node.inlineAfter||node.style||node.listStyle||node.dividerAfter&&node.type!=="section"||
    !node.richText?.length||node.richText.some(x=>x.href||x.bold||x.italic||x.underline||x.strike||x.color||x.sizePt!==undefined||x.spacePt!==undefined)||
    node.richText.map(x=>x.text).join("")!==node.text||node.text!==text(r)||node.text!==heading&&node.text!==heading+" "||
    !segment||segment.mode!=="single"||!segment.newPage||!flat(segment.main).some(n=>n.id===node.id)||!page||!g||g.measuredSizePt!==t.size||
    !original||text(original)!==node.text||original.runs.some(x=>x.link)||!words||words.length<2||words.length>25||words.length!==heading.split(" ").length||
    words[0].start!==0||words.at(-1)!.end!==heading.length||!near(words[0].leftPt,g.bbox[0])||!near(words.at(-1)!.rightPt,g.bbox[2],.5)||!spans?.length||
    !resource||!validatePdfFontResourceEvidence(resource)||resource.page!==r.page||
    !same(resolvePdfReviewedFace(source,[r.sourceId],resource.faceName,t.font),{font:t.font,weight:700,italic:false}))continue;
  const right=node.dates??node.trailingDetail?.text;
  if(right){
   const oi=source.evidence.rows.indexOf(original),next=source.evidence.rows[oi+1],cell=next&&page.rows.find(g=>g.sourceId===next.sourceId);
   if(!next||next.page!==r.page||text(next)!==right||!cell||!near(cell.bbox[3],g.bbox[3],.05)||cell.bbox[0]-g.bbox[2]<18||node.dates!==r.date?.text||node.trailingDetail?.text!==r.detail?.text)continue;
  }
  const family={family:t.font,weight:700 as const,italic:false},key=JSON.stringify(family);
  if(!faces.has(key))faces.set(key,await loadNativeAdvanceFace(family,fetcher));
  const exact=faces.get(key),version=exact&&nativeAdvanceVersion(exact);
  if(!exact||!version||!resource.version||resource.version.version!==version||resource.version.headRevisionFixed!==Math.round(Number(version)*65536)||
    !corroborateNativeAdvanceGlyphs(exact,heading,resource.glyphWidths))continue;
  const tokens:NativeAdvanceRow["tokens"]=[];let valid=true;
  for(const [i,w] of words.entries()){
   const next=words[i+1],paint=spans.filter(s=>s.paintIndex===w.paintIndex&&s.faceName===w.faceName&&s.sizePt===w.sizePt&&s.start<=w.start&&s.end>=w.end);
   if(w.text!==heading.slice(w.start,w.end)||w.faceName!==resource.faceName||w.sizePt!==t.size||!near(w.rightPt-w.leftPt,w.widthPt,.0002)||paint.length!==1||
     w.leftPt<paint[0].bbox[0]-.025||w.rightPt>paint[0].bbox[2]+.5||next&&(next.start!==w.end+1||heading[w.end]!==" "||next.leftPt<=w.rightPt)){valid=false;break;}
   if(next)tokens.push({start:w.start,end:next.start,sourceWidthPt:w.widthPt,sourceAdvancePt:next.leftPt-w.leftPt});
  }
  if(!valid||total+tokens.length>512)continue;
  const body=page.widthPt-((design.marginLeft??design.margin??16)+(design.marginRight??design.margin??16))*72/25.4,
    row:NativeSourceTitleAdvanceRow={blockId:node.id,blockSha256:firstDisplayNodeSha256(node),font:t.font,weight:700,italic:false,sizePt:t.size,assetSha256:exact.identity.sha256,version,tokens,tailWidthPt:words.at(-1)!.widthPt};
  if(!planNativeSourceTitleAdvance(node.text,row,exact,body))continue;
  titleRows.push(row);total+=tokens.length;
 }
 if(!rows.length&&!titleRows.length)return;
 const witness={documentSha256:nativeDisplayDocumentSha256(design,nodes),rows,...(titleRows.length?{titleRows}:{})};
 return applicableNativeAdvanceWitnesses({children:nodes,design:{...design,nativeAdvanceWitnesses:witness}})?witness:undefined;
}
