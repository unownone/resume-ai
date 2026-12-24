import type {ResumeNode,RichTextRun,Typography} from "../packages/domain/types.ts";
import type {ImportEvidence} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {resolvePdfReviewedFace} from "./historical-font-review.ts";
import {attachPdfContinuation,detachPdfContinuation,continuationSourceIds,groupedPdfBullet,type ContinuationPair} from "./pdf-continuation-review.ts";
import {proposePdfJustification} from "./pdf-word-spacing-review.ts";
import {provePdfSourceSpaces,type PdfNaturalSpaceMeasure} from "./pdf-explicit-space-review.ts";
import {safeInlineSpace} from "../packages/domain/rich-text.ts";
type Row=ImportEvidence["rows"][number];
const text=(r:Row)=>r.runs.map(x=>x.text).join("");
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const near=(a:number,b:number,t=.025)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const flat=(nodes:readonly ResumeNode[]):ResumeNode[]=>nodes.flatMap(n=>[n,...flat(n.children??[])]);
const plain=(run:RichTextRun)=>!run.href&&!run.bold&&!run.italic&&!run.underline&&!run.strike&&!run.color&&run.sizePt===undefined&&run.spacePt===undefined;
export type SourceJoinedWord={start:number;end:number;text:string;leftPt:number;rightPt:number};
export type SourceJoinedLine={sourceId:string;start:number;end:number;words:SourceJoinedWord[]};
export type PdfJoinedBlankProposal={basis?:"repeated-sentence-gap";sourceId:string;blockId:string;sourceLines:SourceJoinedLine[];spaces:{offset:number;spacePt:number}[];originalRuns:RichTextRun[];originalTypography:Typography;originalType:ResumeNode["type"];runs:RichTextRun[]};
export type MeasuredJoinedWordLines={text:string;face:PdfNaturalSpaceMeasure["face"];sizePt:number;lines:{start:number;end:number;words:SourceJoinedWordWithoutId[]}[]};
type SourceJoinedWordWithoutId=SourceJoinedWord;

/** Source-specific exact compressed gaps in the interior of already joined,
 * independently justified PDF rows. The literal marker is excluded, the
 * ordinary source-line join separator remains a normal editable space, and
 * the naturally ragged final line is untouched. No font/letter scaling,
 * inferred wrapping, desired output widths, or forced source line breaks. */
export function proposePdfJoinedBlanks(source:PdfFontEvidence,review:ImportEvidence,refs:readonly {sourceId:string;blockId:string;page?:number}[],nodes:readonly ResumeNode[],pairs:readonly ContinuationPair[],measurements:readonly PdfNaturalSpaceMeasure[]):PdfJoinedBlankProposal[]{
 if(review.format!=="pdf")return [];
 const justified=new Set(proposePdfJustification(source,review,refs,nodes,pairs).map(q=>q.blockId));
 const byId=new Map(flat(nodes).map(n=>[n.id,n]));
 const candidates=measurements.flatMap(m=>{
  const matching=pairs.filter(p=>p.firstSourceId===m.sourceId),node=byId.get(m.blockId),current=review.rows.find(r=>r.sourceId===m.sourceId);
  const compressed=!!node&&justified.has(node.id)&&node.typography?.align==="justify";
  const sentence=!!node&&node.type==="paragraph"&&(node.typography?.align??"left")==="left"&&node.typography?.weight===400&&!node.typography?.italic;
  if(matching.length!==1||!node||!current||!compressed&&!sentence||node.hidden||node.children?.length||node.dates||node.trailingDetail||
    node.type!==current.kind||!["paragraph","bullet"].includes(node.type)||!node.typography||
    node.typography.font!==m.face.font||node.typography.weight!==m.face.weight||!!node.typography.italic!==m.face.italic||node.typography.size!==m.sizePt||
    (node.typography.letterSpacing??0)!==0||node.typography.underline||node.typography.strike||
    node.text!==m.text||m.text!==text(current)||!node.richText?.length||!node.richText.every(plain)||node.richText.map(r=>r.text).join("")!==m.text||
    measurements.filter(q=>q.sourceId===m.sourceId||q.blockId===m.blockId).length!==1||!m.words?.length||
    !Number.isFinite(m.naturalSpacePt)||m.naturalSpacePt<m.sizePt*.15||m.naturalSpacePt>m.sizePt*.65||
    !Number.isFinite(m.naturalWidthPt)||m.naturalWidthPt<=0)return [];
  const pair=matching[0],ids=continuationSourceIds(pair),matchRefs=refs.filter(r=>r.sourceId===m.sourceId&&r.blockId===m.blockId&&r.page===pair.page);
  if(matchRefs.length!==1||ids.length<2||ids.length>4||new Set(ids).size!==ids.length)return [];
  try{const isolated={...review,rows:[current]};if(!same(attachPdfContinuation(source,detachPdfContinuation(source,isolated,pair),pair).rows,[current]))return [];}catch{return [];}
  const originals=ids.map(id=>source.evidence.rows.find(r=>r.sourceId===id&&r.page===pair.page));
  if(originals.some(r=>!r||r.runs.some(run=>run.link)))return [];
  const first=originals[0]!,grouped=node.type==="bullet"?groupedPdfBullet(first):undefined;
  if(node.type==="bullet"&&!grouped)return [];
  const skip=grouped?text(first).length-text(grouped).length:0;
  const expected=[...m.text.matchAll(/\S+/gu)];
  if(expected.length!==m.words.length||m.spaces?.length!==expected.length-1||expected.length>128||m.text!==m.text.trim()||/[\t\r\n]| {2,}/u.test(m.text))return [];
  const actualByStart=new Map<number,NonNullable<PdfNaturalSpaceMeasure["words"]>[number]>();
  for(const [i,w] of m.words.entries()){
   const e=expected[i];if(w.start!==e.index||w.end!==w.start+e[0].length||w.text!==e[0]||w.sizePt!==m.sizePt||!same(w.face,m.face)||
    !Number.isFinite(w.widthPt)||w.widthPt<=0||w.widthPt>1000||w.leftPt===undefined||w.rightPt===undefined||!near(w.rightPt-w.leftPt,w.widthPt))return [];
   if(!i&&!near(w.leftPt,0)||i===m.words.length-1&&!near(w.rightPt,m.naturalWidthPt))return [];
   if(i){const prior=m.words[i-1],space=m.spaces![i-1];if(prior.rightPt===undefined||space.offset!==prior.end||w.start!==prior.end+1||m.text[space.offset]!==" "||!near(w.leftPt-prior.rightPt,space.spacePt)||!near(space.spacePt,m.naturalSpacePt,.025))return [];}
   actualByStart.set(w.start,w);
  }
  // The actual natural word and individually observed whitespace ranges
  // close by adjacency and both absolute endpoints. Do not accumulate
  // independently rounded DOM widths or replace them with an average.
  let reconstructed="",marks:{offset:number;spacePt:number}[]=[],sourceLines:SourceJoinedLine[]=[],changed=false;
  for(const [index,row] of originals.entries()){
   const raw=text(row!),omit=index===0?skip:0,body=raw.slice(omit);
   if(!body||body!==body.trim()||/[\t\r\n]| {2,}/u.test(body))return [];
   if(index)reconstructed+=" ";
   const lineStart=reconstructed.length;reconstructed+=body;
   const proof=provePdfSourceSpaces(source,row!.sourceId),sourceWords=source.visualEvidence?.lexicalWords?.[row!.sourceId],spans=source.visualEvidence?.rows[row!.sourceId];
   const page=source.pages.find(p=>p.page===pair.page&&!p.rotation),geometry=page?.rows.find(r=>r.sourceId===row!.sourceId);
   if(!proof||!sourceWords?.length||!spans||!geometry||proof.wideSeparators?.length||proof.spaces.some(s=>s.linked)||
     proof.sizePt!==m.sizePt||!same(resolvePdfReviewedFace(source,[row!.sourceId],proof.faceName,m.face.font),m.face))return [];
   const lexical=[...raw.matchAll(/\S+/gu)];if(lexical.length!==sourceWords.length||proof.spaces.length!==sourceWords.length-1)return [];
   let sum=0;
   for(const [j,w] of sourceWords.entries()){
    const e=lexical[j];if(w.start!==e.index||w.end!==w.start+e[0].length||w.text!==e[0]||w.faceName!==proof.faceName||w.sizePt!==m.sizePt||
      !Number.isFinite(w.widthPt)||w.widthPt<=0||w.widthPt>1000||!near(w.rightPt-w.leftPt,w.widthPt,.0002)||
      !Number.isFinite(w.leftPt)||!Number.isFinite(w.rightPt))return [];
    const operator=spans.filter(s=>s.paintIndex===w.paintIndex&&s.faceName===w.faceName&&s.sizePt===w.sizePt&&s.start<=w.start&&s.end>=w.end);
    if(operator.length!==1||w.leftPt<operator[0].bbox[0]-.025||w.rightPt>operator[0].bbox[2]+.5)return [];
    if(!j&&!near(w.leftPt,geometry.bbox[0])||j===sourceWords.length-1&&!near(w.rightPt,geometry.bbox[2],.5))return [];
    if(j){const prior=sourceWords[j-1],gap=proof.spaces[j-1];if(gap.offset!==prior.end||w.start!==prior.end+1||!near(w.leftPt-prior.rightPt,gap.spacePt))return [];}
    sum+=w.widthPt;
   }
   if(!near(sum+proof.spaces.reduce((s,g)=>s+g.spacePt,0),proof.widthPt,.25))return [];
   const bodyWords=sourceWords.filter(w=>w.start>=omit),bodyGaps=proof.spaces.filter(g=>g.offset>=omit);
   if(bodyWords.length!==[...body.matchAll(/\S+/gu)].length||bodyWords.length!==bodyGaps.length+1||bodyWords[0]?.start!==omit||bodyWords.at(-1)?.end!==raw.length)return [];
   const mapped:SourceJoinedWord[]=[];
   for(const w of bodyWords){
    const start=lineStart+w.start-omit,end=lineStart+w.end-omit,actual=actualByStart.get(start);
    if(!actual||actual.end!==end||actual.text!==w.text||!near(actual.widthPt,w.widthPt,.10))return [];
    mapped.push({start,end,text:w.text,leftPt:w.leftPt,rightPt:w.rightPt});
   }
   sourceLines.push({sourceId:row!.sourceId,start:lineStart,end:reconstructed.length,words:mapped});
   // Preserve only completely source-measured compressed *internal* blanks
   // on a nonfinal source line. The final natural line and ordinary
   // reconstructed source-line separator remain semantically unchanged.
   if(sentence){
    // A repeated ordinary sentence separator is measured directly, never
    // inferred from a desired line or from a font-space convention. Require
    // every other word and gap in both complete physical lines to agree.
    if(bodyGaps.length<3)return [];
    for(const g of bodyGaps){
     if(near(g.spacePt,m.naturalSpacePt,.035))continue;
     const offset=lineStart+g.offset-omit,delta=g.spacePt-m.naturalSpacePt;
     if(index===originals.length-1||delta<m.sizePt*.05||delta>m.sizePt*.12||
        !/[.!?]$/u.test(raw.slice(0,g.offset))||!/[A-Z]/u.test(raw[g.offset+1]??"")||
        m.text[offset]!==" "||g.linked||safeInlineSpace(g.spacePt)===undefined)return [];
     marks.push({offset,spacePt:g.spacePt});changed=true;
    }
   }else if(index===originals.length-1){if(bodyGaps.some(g=>!near(g.spacePt,m.naturalSpacePt,.035)))return [];}
   else{
    const sorted=bodyGaps.map(g=>g.spacePt).sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length/2)];
    if(sorted.length<3||m.naturalSpacePt-median<m.sizePt*.04||bodyGaps.some(g=>g.spacePt>=m.naturalSpacePt-.025||safeInlineSpace(g.spacePt)===undefined))return [];
    for(const g of bodyGaps){const offset=lineStart+g.offset-omit;if(m.text[offset]!==" ")return [];marks.push({offset,spacePt:g.spacePt});}
    changed=true;
   }
  }
  if(!changed||reconstructed!==m.text||!marks.length||new Set(marks.map(g=>g.offset)).size!==marks.length)return [];
  const byOffset=new Map(marks.map(g=>[g.offset,g.spacePt])),runs:RichTextRun[]=[];let offset=0;
  for(const run of node.richText){
   let start=0;
   for(let j=0;j<run.text.length;j++){const space=byOffset.get(offset+j);if(space===undefined)continue;
    if(run.text[j]!==" ")return [];if(j>start)runs.push({...run,text:run.text.slice(start,j)});runs.push({text:" ",spacePt:space});start=j+1;}
   if(start<run.text.length)runs.push({...run,text:run.text.slice(start)});offset+=run.text.length;
  }
  if(runs.length>40||runs.map(r=>r.text).join("")!==m.text)return [];
  return [{...(sentence?{basis:"repeated-sentence-gap" as const}:{}),sourceId:m.sourceId,blockId:m.blockId,sourceLines,spaces:marks,originalRuns:structuredClone(node.richText),originalTypography:structuredClone(node.typography),originalType:node.type,runs}];
 });
 // Corroborate an isolated positive authored separator with a second
 // complete, independent same-font source join (never the same source row).
 return candidates.filter(p=>p.basis!=="repeated-sentence-gap"||p.spaces.length===1&&candidates.some(q=>q!==p&&q.basis===p.basis&&q.spaces.length===1&&
  !q.sourceLines.some(l=>p.sourceLines.some(r=>r.sourceId===l.sourceId))&&same(q.originalTypography.font,p.originalTypography.font)&&
  q.originalTypography.size===p.originalTypography.size&&q.originalTypography.weight===p.originalTypography.weight&&
  near(q.spaces[0].spacePt,p.spaces[0].spacePt,.025)));
}
export function applyPdfJoinedBlanks(nodes:readonly ResumeNode[],proposals:readonly PdfJoinedBlankProposal[]):ResumeNode[]{
 return nodes.map(n=>{
  const matches=proposals.filter(p=>p.blockId===n.id),p=matches.length===1?matches[0]:undefined;
  const safe=p&&!n.hidden&&!n.children?.length&&!n.dates&&!n.trailingDetail&&n.type===p.originalType&&same(n.richText,p.originalRuns)&&same(n.typography,p.originalTypography)&&n.text===p.runs.map(r=>r.text).join("");
  return {...n,...(safe?{richText:structuredClone(p.runs)}:{}),...(n.children?{children:applyPdfJoinedBlanks(n.children,proposals)}:{})};
 });
}
export function validateMeasuredPdfJoinedBlanks(proposals:readonly PdfJoinedBlankProposal[],before:readonly {id:string;lineCount?:number;segment?:number;region?:string}[],after:readonly {id:string;lineCount?:number;segment?:number;region?:string;actualWordLines?:MeasuredJoinedWordLines}[]):boolean{
 const selected=new Map(proposals.map(p=>[p.blockId,p])),positive=proposals.filter(p=>p.basis==="repeated-sentence-gap");
 if(positive.length===1)return false;
 if(selected.size!==proposals.length||before.length!==after.length||new Set(before.map(m=>m.id)).size!==before.length||
    before.some((m,i)=>m.id!==after[i].id||m.segment!==after[i].segment||m.region!==after[i].region||!selected.has(m.id)&&m.lineCount!==after[i].lineCount))return false;
 for(const [id,p] of selected){
  const metric=after.find(m=>m.id===id),actual=metric?.actualWordLines;
  if(p.basis==="repeated-sentence-gap"&&before.find(m=>m.id===id)?.lineCount!==p.sourceLines.length)return false;
  if(!actual||metric?.lineCount!==p.sourceLines.length||actual.lines.length!==p.sourceLines.length||actual.text!==p.runs.map(r=>r.text).join("")||
     actual.face.font!==p.originalTypography.font||actual.face.weight!==p.originalTypography.weight||actual.face.italic!==!!p.originalTypography.italic||actual.sizePt!==p.originalTypography.size)return false;
  for(const [i,line] of p.sourceLines.entries()){
   const got=actual.lines[i];if(got.start!==line.start||got.end!==line.end||got.words.length!==line.words.length||
    line.words.some((w,j)=>{const v=got.words[j];return w.start!==v.start||w.end!==v.end||w.text!==v.text||
     !near(w.leftPt,v.leftPt,.75)||!near(w.rightPt,v.rightPt,.75);}))return false;
   if(p.basis==="repeated-sentence-gap")for(const gap of p.spaces.filter(g=>g.offset>=line.start&&g.offset<line.end)){
    const idx=got.words.findIndex(w=>w.end===gap.offset),a=got.words[idx],b=got.words[idx+1];
    if(!a||!b||b.start!==gap.offset+1||!near(b.leftPt-a.rightPt,gap.spacePt,.035))return false;
   }
  }
 }
 return true;
}
