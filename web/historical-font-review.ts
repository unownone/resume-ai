import {exactBundledPdfFace} from "./pdf-font-review.ts";
import {validatePdfFontResourceEvidence} from "./pdf-font-version.ts";
import {proposeSourceFontVersion} from "../packages/fonts/source-font-version.ts";
import {historicalFamilyForVersion,historicalPortableFamilies} from "../packages/fonts/historical.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import type {proposePdfFonts} from "./pdf-font-review.ts";
import type {ContinuationPair} from "./pdf-continuation-review.ts";
import {continuationSourceIds} from "./pdf-continuation-review.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import type {TexTypographyProposal} from "./tex-typography-review.ts";
type FontProposal=ReturnType<typeof proposePdfFonts>[number];
const normalizedSourceFace=(name:string|undefined)=>name?.replace(/^[A-Z]{6}\+/u,"");
function verifiedSourceFaceName(source:PdfFontEvidence,id:string,rowName:string|undefined):string|undefined{
 const mapped=normalizedSourceFace(source.observedFaceNames?.[id]),embedded=normalizedSourceFace(rowName);
 return mapped&&embedded&&mapped!==embedded?undefined:mapped??embedded;
}

export type HistoricalSourceRow={blockId:string;sourceIds:string[];familyKey:string;versionId:string;resourceKeys:string[];face:FontProposal["face"];matchedGlyphs:number};
/** Refinement of the existing exact-face review only. Every explicitly
 * joined source row must independently bind to the same corroborated
 * version, and no inheriting container may alter unknown descendants.
 * A candidate requires separate user review; no source payload is used. */
export function proposePdfHistoricalSourceRows(source:PdfFontEvidence,base:readonly FontProposal[],continuations:readonly ContinuationPair[],children:readonly ResumeNode[]):HistoricalSourceRow[]{
 const visual=source.visualEvidence;if(!visual?.rowFontResources||!visual.fontResources)return [];
 const nodes=new Map<string,ResumeNode>();const walk=(items:readonly ResumeNode[])=>{for(const n of items){nodes.set(n.id,n);walk(n.children??[]);}};walk(children);
 const exactBlocks=new Set(base.map(p=>p.blockId));
 const descendantsExplicit=(items:readonly ResumeNode[]):boolean=>items.every(n=>!n.text.trim()||exactBlocks.has(n.id)||!!n.typography?.font)&&items.every(n=>descendantsExplicit(n.children??[]));
 return base.flatMap(p=>{
  const node=nodes.get(p.blockId);if(!node||node.hidden||(node.type==="section"||node.type==="header")&&!descendantsExplicit(node.children??[]))return [];
  const pairs=continuations.filter(pair=>continuationSourceIds(pair).includes(p.sourceId));
  if(pairs.length>1||pairs.length===1&&pairs[0].firstSourceId!==p.sourceId)return [];
  const sourceIds=pairs.length?continuationSourceIds(pairs[0]):[p.sourceId];
  const resourceKeys=sourceIds.map(id=>visual.rowFontResources![id]);
  if(resourceKeys.some((key,index)=>{
    const resource=visual.fontResources![key],row=source.evidence.rows.find(r=>r.sourceId===sourceIds[index]);
    return !key||!validatePdfFontResourceEvidence(resource)||!row||resource.page!==row.page||key!==resource.page+":"+resource.resourceId||resource.faceName!==verifiedSourceFaceName(source,row.sourceId,row.observedFont);
  }))return [];
  const proofs=resourceKeys.map(key=>{const r=visual.fontResources![key];return proposeSourceFontVersion(r.faceName,r.version,r.glyphWidths);});
  const first=proofs[0];if(!first||proofs.some(r=>!r||r.versionId!==first.versionId||r.fontFamily!==p.face.font||r.weight!==p.face.weight||(r.style==="italic")!==p.face.italic))return [];
  const familyKey=historicalFamilyForVersion(first.versionId);if(!familyKey)return [];
  return [{blockId:p.blockId,sourceIds,familyKey,versionId:first.versionId,resourceKeys,face:{...p.face,font:familyKey},matchedGlyphs:Math.min(...proofs.map(r=>r!.matchedGlyphs))}];
 });
}
export function applyReviewedHistoricalProposals(base:readonly FontProposal[],proposals:readonly HistoricalSourceRow[],accepted:boolean,explicitFamily?:string):FontProposal[]{
 const explicit=explicitFamily&&historicalPortableFamilies[explicitFamily];
 const byId=new Map((accepted?proposals:[]).map(p=>[p.blockId,p]));
 return base.map(p=>{
  const verified=byId.get(p.blockId);
  if(explicit&&explicit.fontFamily===p.face.font&&explicit.faces.some(f=>f.weight===p.face.weight&&(f.style==="italic")===p.face.italic))
    return {...p,face:{...p.face,font:explicitFamily!}};
  const valid=verified&&verified.sourceIds.includes(p.sourceId)&&historicalPortableFamilies[verified.familyKey]?.fontFamily===p.face.font&&verified.face.weight===p.face.weight&&verified.face.italic===p.face.italic;
  return valid?{...p,face:verified.face}:p;
 });
}
/** A TeX family declaration does not identify a historical version. The
 * user may explicitly choose a separately licensed exact known version
 * for this family. No other family, size or source structure is changed. */
export function applyExplicitTexHistoricalVersion(proposal:TexTypographyProposal,familyKey:string):TexTypographyProposal{
 const historical=historicalPortableFamilies[familyKey];if(!historical)return proposal;
 const font=(name:string|undefined)=>name===historical.fontFamily?familyKey:name;
 return {...proposal,design:{...proposal.design,...(proposal.design.font?{font:font(proposal.design.font)}:{})},
  rows:proposal.rows.map(row=>({...row,typography:{...row.typography,...(row.typography.font?{font:font(row.typography.font)}:{})}})),
  ...(proposal.date?{date:{...proposal.date,...(proposal.date.font?{font:font(proposal.date.font)}:{})}}:{})};
}

/** Resolve the selected historical family only where every actual source
 * row binds to a corroborated resource of that exact version/face. Explicit
 * uncorroborated substitution remains a valid editable choice, but does not
 * turn on any additional exact-source geometry claim. Nonhistorical
 * selections preserve the prior name-based proof behavior. */
export function resolvePdfReviewedFace(source:PdfFontEvidence,sourceIds:readonly string[],name:string|undefined,candidateFont:string|undefined){
 if(!name)return;
 const face=exactBundledPdfFace(name);if(!face)return;
 const historical=candidateFont&&historicalPortableFamilies[candidateFont];
 if(!historical)return face;
 if(!sourceIds.length||sourceIds.length>180||historical.fontFamily!==face.font||!historical.faces.some(f=>f.weight===face.weight&&(f.style==="italic")===face.italic))return;
 const visual=source.visualEvidence;
 if(!visual?.rowFontResources||!visual.fontResources)return;
 for(const id of sourceIds){
  const key=visual.rowFontResources[id],resource=visual.fontResources[key],row=source.evidence.rows.find(r=>r.sourceId===id);
  if(!validatePdfFontResourceEvidence(resource)||!row||row.page!==resource.page||key!==resource.page+":"+resource.resourceId||resource.faceName!==verifiedSourceFaceName(source,row.sourceId,row.observedFont))return;
  const proof=proposeSourceFontVersion(resource.faceName,resource.version,resource.glyphWidths);
  if(!proof||proof.versionId!==historical.versionId||proof.fontFamily!==face.font||proof.weight!==face.weight||(proof.style==="italic")!==face.italic)return;
 }
 return {...face,font:candidateFont!};
}

/** A raw TeX family declaration has no version evidence. An independently
 * reviewed explicit historical selection may retain the declared family/style
 * semantics for structural proofs, but never implies an inferred exact source
 * version. Physical measurements must still use the actual loaded alias. */
export function matchesReviewedTexSourceFace(sourceFont:string|undefined,actualFont:string|undefined,weight:number|undefined,italic:boolean,approvedAlias?:string):boolean{
 if(!sourceFont||!actualFont)return false;
 if(sourceFont===actualFont)return true;
 if(!approvedAlias||actualFont!==approvedAlias)return false;
 const historical=historicalPortableFamilies[approvedAlias];
 return !!historical&&historical.fontFamily===sourceFont&&historical.faces.some(f=>f.weight===weight&&(f.style==="italic")===italic);
}

/** Mixed rows lack a single row font. Require exact local paint-resource
 * binding and independently corroborated historical version for each span.
 * Explicit alias selection alone never justifies this geometry witness. */
export function resolvePdfReviewedSpanFace(source:PdfFontEvidence,sourceId:string,span:import("./pdf-visual-evidence.ts").PdfObservedText,candidateFont:string){
 const face=span.faceName&&exactBundledPdfFace(span.faceName);if(!face)return;
 const historical=historicalPortableFamilies[candidateFont];if(!historical)return face;
 const visual=source.visualEvidence,row=source.evidence.rows.find(r=>r.sourceId===sourceId);
 if(!visual||!row||!Number.isInteger(span.paintIndex)||span.paintIndex!<0||span.paintIndex!>=20000||
    historical.fontFamily!==face.font||!historical.faces.some(f=>f.weight===face.weight&&(f.style==="italic")===face.italic)||
    visual.rows[sourceId]?.filter(s=>JSON.stringify(s)===JSON.stringify(span)).length!==1)return;
 if(source.evidence.rows.filter(r=>r.page===row.page).flatMap(r=>visual.rows[r.sourceId]??[]).filter(s=>s.text.trim()&&s.paintIndex===span.paintIndex).length!==1)return;
 const key=row.page+":"+span.paintIndex,binding=visual.paintFontResources?.[key],resource=binding&&visual.fontResources?.[binding.resourceKey];
 if(binding?.sourceId!==sourceId||!validatePdfFontResourceEvidence(resource)||resource.page!==row.page||
    binding.resourceKey!==resource.page+":"+resource.resourceId||resource.faceName!==normalizedSourceFace(span.faceName))return;
 const proof=proposeSourceFontVersion(resource.faceName,resource.version,resource.glyphWidths);
 if(!proof||proof.versionId!==historical.versionId||proof.fontFamily!==face.font||proof.weight!==face.weight||(proof.style==="italic")!==face.italic)return;
 return {...face,font:candidateFont};
}
