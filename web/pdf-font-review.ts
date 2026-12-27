import {continuationSourceIds} from "./pdf-continuation-review.ts";
import {verifiedPdfDetailReplay,type TrailingDetailPair} from "./pdf-trailing-detail-review.ts";
import {proposePdfRunEmphasis} from "./pdf-run-emphasis.ts";
import ralewayLatinCoverage from "../packages/fonts/raleway-latin-coverage.json" with {type:"json"};
import type { ResumeNode, Typography } from "../packages/domain/types.ts";
import type { ImportEvidence } from "../server/import-evidence.ts";
import type { PdfEvidence } from "./pdf-import-evidence.ts";
import { attachPdfContinuation, detachPdfContinuation, type ContinuationPair, groupedPdfBullet } from "./pdf-continuation-review.ts";

import {attachPdfRoleDate,detachPdfRoleDate,type DatePair} from "./pdf-role-date-review.ts";

export type PdfFontEvidence=PdfEvidence & { observedFaceNames?: Record<string,string> };
type Face=Required<Pick<Typography,"font"|"weight"|"italic">>;
type Proposal={sourceId:string;blockId:string;name:string;face:Face};
const weights=[["Thin",100],["ExtraLight",200],["Light",300],["Regular",400],["Medium",500],["SemiBold",600],["Bold",700],["ExtraBold",800],["Black",900]] as const;
const names=new Map<string,Face>();
// These are the exact PostScript names of the existing bundled static WOFF
// faces (name-table ID 6). No prefix matching, unknown suffixes, font-family
// guessing, arbitrary URLs, or downloaded/embedded font binaries.
for(const [prefix,font,min,max] of [["Inter","Inter",100,900],["InstrumentSans","Instrument Sans",400,700],["SourceSerif4","Source Serif 4",200,900],["NotoSans","Noto Sans",100,900],["SpaceGrotesk","Space Grotesk",300,700],["Raleway","Raleway",100,900]] as const){
  for(const [style,weight] of weights)if(weight>=min&&weight<=max){
    names.set(prefix+"-"+style,{font,weight,italic:false});
    if(font!=="Space Grotesk")names.set(prefix+"-"+(weight===400?"Italic":style+"Italic"),{font,weight,italic:true});
    // Full name (name-table ID 4) independently checked from each pinned WOFF face.
    if(font==="Noto Sans"||font==="Space Grotesk"||font==="Raleway")names.set(font+" "+style,{font,weight,italic:false});
    if(font==="Noto Sans"||font==="Raleway")names.set(font+" "+(weight===400?"Italic":style+" Italic"),{font,weight,italic:true});
  }
}
import { isResumeFont } from "../packages/fonts/catalog.ts";

export function exactBundledPdfFace(name:string):Face|undefined{
  const face=names.get(name.replace(/^[A-Z]{6}\+/,""));
  return face&&{...face};
}
const psStyleSuffixes: readonly [string, number, boolean][] = [
  ["ExtraBoldItalic", 800, true], ["SemiBoldItalic", 600, true], ["ExtraLightItalic", 200, true],
  ["BoldItalic", 700, true], ["MediumItalic", 500, true], ["LightItalic", 300, true],
  ["BlackItalic", 900, true], ["ThinItalic", 100, true], ["Italic", 400, true],
  ["ExtraBold", 800, false], ["SemiBold", 600, false], ["ExtraLight", 200, false],
  ["Regular", 400, false], ["Medium", 500, false], ["Light", 300, false],
  ["Black", 900, false], ["Bold", 700, false], ["Thin", 100, false],
];
/** Resolve an embedded PostScript name against bundled faces first, then the Google Fonts catalog. */
export function resolvePdfCatalogFace(name: string): Face | undefined {
  const bundled = exactBundledPdfFace(name);
  if (bundled) return bundled;
  const clean = name.replace(/^[A-Z]{6}\+/u, "").trim();
  const dash = clean.lastIndexOf("-");
  const rawFamily = dash > 0 ? clean.slice(0, dash) : clean;
  const rawStyle = dash > 0 ? clean.slice(dash + 1) : "Regular";
  const matchedStyle = psStyleSuffixes.find(([suffix]) => suffix.toLowerCase() === rawStyle.toLowerCase());
  if (!matchedStyle) return undefined;
  const candidates = [rawFamily, rawFamily.replace(/([a-z0-9])([A-Z])/gu, "$1 $2")];
  for (const candidate of candidates) {
    if (isResumeFont(candidate)) {
      return { font: candidate, weight: matchedStyle[1], italic: matchedStyle[2] };
    }
  }
  return undefined;
}
/** Pinned Raleway is Latin-subset only: all selected characters must be in
 * the intersection of the independently SHA-pinned 18 static faces' cmaps. */
export function exactPdfFaceCoversText(face:Face,text:string):boolean {
 if(face.font!=="Raleway")return true;
 return [...text].every(char=>{const cp=char.codePointAt(0)!;return /[\t\r\n]/u.test(char)||ralewayLatinCoverage.some(([lo,hi])=>cp>=lo&&cp<=hi);});
}
const equalRuns=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** Transfer metadata only when independent bounded passes return identical rows and geometry. */
export function mergePdfFontNames(base:PdfEvidence,metadata:PdfEvidence):PdfFontEvidence{
  if(base.evidence.rows.length!==metadata.evidence.rows.length||
     JSON.stringify(base.pages)!==JSON.stringify(metadata.pages))return base;
  const observedFaceNames:Record<string,string>=Object.create(null);
  for(const [index,a] of base.evidence.rows.entries()){
    const b=metadata.evidence.rows[index];
    if(a.sourceId!==b.sourceId||a.page!==b.page||!equalRuns(a.runs,b.runs))return base;
    if(b.observedFont)observedFaceNames[a.sourceId]=b.observedFont;
  }
  if(!Object.keys(observedFaceNames).length)return base;
  // Do not alter canonical evidence, geometry, row text or source order.
  const warnings=base.warnings.filter(w=>w.code!=="original_font_unverified"||
    !base.evidence.rows.filter(r=>r.page===w.page).every(r=>observedFaceNames[r.sourceId]));
  return {...base,warnings,observedFaceNames};
}
export function proposePdfFonts(source:PdfFontEvidence,review:ImportEvidence,provenance:readonly {sourceId:string;blockId:string;page?:number}[],children:readonly ResumeNode[],continuations:readonly ContinuationPair[]=[],datePairs:readonly DatePair[]=[],mixedEmphasisAccepted=false,detailPairs:readonly TrailingDetailPair[]=[]):Proposal[]{
  if(!source.observedFaceNames||review.format!=="pdf")return [];
  const nodes=new Map<string,ResumeNode>();
  function walk(list:readonly ResumeNode[]){for(const n of list){nodes.set(n.id,n);walk(n.children??[]);}}
  walk(children);
  const proposals=review.rows.flatMap(row=>{
    const original=source.evidence.rows.find(r=>r.sourceId===row.sourceId);
    if(!original||row.page!==original.page||row.observedFont!==original.observedFont||review.rows.filter(r=>r.sourceId===row.sourceId).length!==1)return [];
    if(row.detail&&!verifiedPdfDetailReplay(source,review,row,provenance,detailPairs))return [];
    if(row.date){
      const claims=datePairs.filter(p=>p.roleSourceId===row.sourceId);
      const pair=claims[0];
      if(row.kind!=="role"||claims.length!==1||pair.page!==row.page||
         datePairs.filter(p=>p.dateSourceId===pair.dateSourceId).length!==1||
         review.rows.some(r=>r.sourceId===pair.dateSourceId)||provenance.some(p=>p.sourceId===pair.dateSourceId)||
         !equalRuns(row.runs,original.runs))return [];
      try{
        const isolated={...review,rows:[row]};
        if(!equalRuns(attachPdfRoleDate(source,detachPdfRoleDate(source,isolated,pair),pair).rows,[row]))return [];
      }catch{return [];}
    }
    const name=source.observedFaceNames![row.sourceId];
    const face=name&&exactBundledPdfFace(name);
    const grouped=row.kind==="bullet"?groupedPdfBullet(original):undefined;
    if(row.kind==="bullet"&&!grouped)return [];
    if(!equalRuns(row.runs,original.runs)&&!(grouped&&equalRuns(row.runs,grouped.runs))){
      // Only the explicit local Join action may retain a source face across
      // two rows. The removed row must have exactly the same supported face;
      // replay the existing inverse and forward contracts on the selected
      // pair, including their geometry/size, source marks and link spans.
      const claims=continuations.filter(p=>continuationSourceIds(p).includes(row.sourceId));
      const pair=claims[0];
      if(!face||claims.length!==1||pair.firstSourceId!==row.sourceId||pair.page!==row.page||
         continuationSourceIds(pair).slice(1).some(id=>continuations.filter(p=>continuationSourceIds(p).includes(id)).length!==1)||
         review.rows.filter(r=>r.sourceId===row.sourceId).length!==1||
         continuationSourceIds(pair).slice(1).some(id=>review.rows.some(r=>r.sourceId===id)||provenance.some(p=>p.sourceId===id)))return [];
      if(continuationSourceIds(pair).slice(1).some(id=>{const n=source.observedFaceNames![id],f=n&&exactBundledPdfFace(n);return !f||face.font!==f.font||face.weight!==f.weight||face.italic!==f.italic;}))return [];
      try{
        const joined={...review,rows:[row]};
        const restored=detachPdfContinuation(source,joined,pair);
        const replay=attachPdfContinuation(source,restored,pair);
        if(replay.rows.length!==1||!equalRuns(replay.rows[0].runs,row.runs))return [];
      }catch{return [];}
    }
    const matches=provenance.filter(p=>p.sourceId===row.sourceId&&p.page===row.page);
    if(!face||!exactPdfFaceCoversText(face,row.runs.map(r=>r.text).join(""))||matches.length!==1)return [];
    const {blockId}=matches[0];
    const node=nodes.get(blockId);
    // Section/header typography inherits down the tree; never let it alter an
    // unknown, mixed or unrecovered child's face. Leaf rows and independent
    // role/employer labels are safe; attached role dates require the independent
    // exact replay above. The date typography remains a separate reviewed token.
    if(!node||provenance.filter(p=>p.blockId===blockId).length!==1||
       node.hidden||(row.date&&node.type!=="role")||(row.kind==="bullet"&&node.type!=="bullet")||node.dates!==row.date?.text||node.trailingDetail?.text!==row.detail?.text||node.trailingDetail?.href||
       (row.detail&&node.type!=="paragraph")||
       node.richText?.some(run=>run.bold||run.italic)||node.text!==row.runs.map(r=>r.text).join(""))return [];
    return [{sourceId:row.sourceId,blockId,name,face}];
  });
  // A container's typography inherits. Preserve its own verified face only
  // when every visible text-bearing descendant has an independent exact
  // proposal, so no unknown child ever silently adopts a new source face.
  const exactBlocks=new Set(proposals.map(p=>p.blockId));
  if(mixedEmphasisAccepted)for(const proposal of proposePdfRunEmphasis(source,review,provenance,children)){
    // Mixed emphasis proof establishes explicit same-family base font,
    // regular weight/italic baseline, and every visible run's actual mark.
    // Its accepted application therefore isolates it from parent font changes.
    exactBlocks.add(proposal.blockId);
  }
  const allExact=(items:readonly ResumeNode[]):boolean=>items.every(n=>n.hidden||(!n.text.trim()||exactBlocks.has(n.id))&&allExact(n.children??[]));
  return proposals.filter(p=>{const node=nodes.get(p.blockId)!;return (node.type!=="section"&&node.type!=="header")||allExact(node.children??[]);});
}
export function applyPdfFonts(nodes:readonly ResumeNode[],proposals:readonly Proposal[]):ResumeNode[]{
  const faces=new Map(proposals.map(p=>[p.blockId,p.face]));
  return nodes.map(node=>({...node,...(faces.has(node.id)?{typography:{...node.typography,...faces.get(node.id)!}}:{}),
    ...(node.children?{children:applyPdfFonts(node.children,proposals)}:{})}));
}
