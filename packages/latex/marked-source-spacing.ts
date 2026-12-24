import {applicableNativeAdvanceWitnesses} from "../domain/flow-layout.ts";
import {richTextForNode} from "../domain/rich-text.ts";
import type {ResumeDraft,ResumeNode,RichTextRun} from "../domain/types.ts";
import {portableLicensePath,type PortableFonts} from "./portable-fonts.ts";
import {historicalPortableFamilies} from "../fonts/historical.ts";
import {sha256} from "@noble/hashes/sha2.js";
import {bytesToHex} from "@noble/hashes/utils.js";
import {verifyNativeSpaceFace} from "../word/native-space-planner.ts";
import {nativeAdvanceVersion} from "../word/native-advance.ts";
import {modelAdoptedTexMarkedRagged,planAdoptedTexMarkedRagged} from "../word/tex-marked-ragged.ts";

type Draft=Pick<ResumeDraft,"children"|"design"|"photo">;
export const unavailableMarkedLatex="Reviewed source marked spacing could not be reproduced with the exact bundled font; ordinary editable LaTeX spacing was retained.";

/** Separate explicit per-export option; no draft mutation. Only the
 * independently reviewed literal paragraph closure and complete selected
 * source snapshot can supply the source model. Recompute positive glue from
 * exact licensed bundled TTF bytes and retain the complete shape/mark proof.
 * Missing or corrupt assets fail closed to the ordinary native writer. */
export function projectReviewedLatexMarkedSpacing(draft:Draft,included:PortableFonts):{draft:Draft;applied:number}{
 const witness=applicableNativeAdvanceWitnesses(draft)?.texMarkedGlue;
 if(!witness?.rows.length)return {draft,applied:0};
 const byId=new Map<string,ResumeNode>();
 const walk=(ns:readonly ResumeNode[])=>ns.forEach(n=>{if(!n.hidden){byId.set(n.id,n);walk(n.children??[]);}});walk(draft.children);
 const replacements=new Map<string,RichTextRun[]>();
 for(const row of witness.rows){
  const n=byId.get(row.blockId),family=included.families.find(f=>f.family===row.font),bytes=family&&included.files.find(([path])=>path==="fonts/"+family.regular)?.[1];
  const historical=historicalPortableFamilies[row.font],license=historical&&included.files.find(([path])=>path===portableLicensePath(row.font))?.[1];
  if(!historical||!license||bytesToHex(sha256(license))!==historical.license.sha256)return {draft,applied:0};
  const face=bytes&&verifyNativeSpaceFace({family:row.font,weight:400,italic:false},bytes);
  if(!n||!face||face.identity.sha256!==row.assetSha256||nativeAdvanceVersion(face)!==row.version)return {draft,applied:0};
  const runs=richTextForNode(n),model=modelAdoptedTexMarkedRagged(runs,row.sizePt,row.widthPt,face);
  if(!model||!planAdoptedTexMarkedRagged(runs,row,face))return {draft,applied:0};
  const projected=[...model.prefix,...model.runs];if(projected.map(r=>r.text).join("")!==n.text)return {draft,applied:0};
  replacements.set(n.id,projected);
 }
 const map=(ns:readonly ResumeNode[]):ResumeNode[]=>ns.map(n=>({...n,...(replacements.has(n.id)?{richText:replacements.get(n.id)}:{}),...(n.children?{children:map(n.children)}:{})}));
 return {draft:{...draft,children:map(draft.children)},applied:replacements.size};
}
