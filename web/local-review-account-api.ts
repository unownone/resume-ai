import { z } from "zod";
import { RUBRIC_VERSION, PARSER_VERSION, type ReviewResult } from "../server/review-engine.ts";
import { validateLocalReviewImport } from "./review-local-import.ts";
import { validateLocalLens } from "./local-review-lens.ts";
import { reviewLensHash, type ReviewLens, type ReviewTransport, type ReviewTarget } from "./hosted-review-api.ts";

const digest=z.string().regex(/^[a-f0-9]{64}$/u);
const resultId=z.string().regex(/^lr_[a-f0-9-]{36}$/u);
const score=z.number().finite().min(0).max(100);
const record=z.strictObject({
  id:resultId,draftId:z.string().min(1),revision:z.number().int().positive(),revisionHash:digest,lensHash:digest.nullable(),
  source:z.literal("local-byok"),trust:z.literal("self-reported"),providerId:z.literal("local-byok:jev"),
  modelId:z.string().regex(/^[\w.-]{1,80}$/u),rubricVersion:z.literal(RUBRIC_VERSION),parserVersion:z.literal(PARSER_VERSION),
  createdAt:z.number().int().positive(),qualityScore:score,matchScore:score.nullable(),
}).refine(x=>(x.lensHash===null)===(x.matchScore===null));
export type LocalReviewRecord=z.infer<typeof record>;
export async function localReviewAccountAvailable(transport:ReviewTransport) {
  return z.strictObject({available:z.boolean()}).parse(await transport("local/availability",{})).available;
}
export async function saveLocalReview(transport:ReviewTransport,target:ReviewTarget,result:ReviewResult,confirmedLens?:ReviewLens) {
  if(result.match!==null) {
    if(!confirmedLens)throw Error("UNBOUND_JOB_LENS");
    await validateLocalLens(result,confirmedLens);
  } else if(confirmedLens || result.jdLensHash!==undefined) throw Error("INVALID_LENS_BINDING");
  if(result.revisionId!==`${target.id}:${target.revision}`||!digest.safeParse(result.resumeRevisionHash).success)throw Error("INVALID_REVISION_BINDING");
  const r=z.strictObject({saved:z.literal(true),replayed:z.boolean(),record}).parse(await transport("local/import",{target,result,confirm:true,...(confirmedLens?{confirmedLens}:{})}));
  if(r.record.draftId!==target.id||r.record.revision!==target.revision||r.record.revisionHash!==result.resumeRevisionHash||
     r.record.lensHash!==(confirmedLens?result.jdLensHash:null)||r.record.providerId!==result.providerId||r.record.modelId!==result.modelId||r.record.qualityScore!==result.quality.score||
     r.record.matchScore!==(result.match?.score??null))
    throw Error("INVALID_RECEIPT");
  return r.record;
}

export { validateLocalLens } from "./local-review-lens.ts";
export async function listLocalReviews(transport:ReviewTransport,draftId:string) {
  const {items}=z.strictObject({items:z.array(record).max(50)}).parse(await transport("local/list",{draftId}));
  if(items.some(x=>x.draftId!==draftId)||new Set(items.map(x=>x.id)).size!==items.length)throw Error("INVALID_RECEIPT");
  return items;
}
export async function getLocalReview(transport:ReviewTransport,item:LocalReviewRecord) {
  const data=z.strictObject({record,result:z.unknown()}).parse(await transport("local/get",{draftId:item.draftId,id:item.id}));
  if(JSON.stringify(data.record)!==JSON.stringify(item))throw Error("INVALID_RECEIPT");
  const imported=validateLocalReviewImport(data.result,{revisionId:item.draftId+":"+item.revision,revisionHash:item.revisionHash,jdLensHash:item.lensHash??undefined},item.createdAt);
  if(imported.result.modelId!==item.modelId||imported.result.quality.score!==item.qualityScore||
      (imported.result.match?.score??null)!==item.matchScore)throw Error("INVALID_RECEIPT");
  return imported.result;
}
export async function deleteLocalReview(transport:ReviewTransport,target:ReviewTarget,id:string) {
  const r=z.strictObject({deleted:z.literal(true),id:resultId}).parse(await transport("local/delete",{target,id,confirm:true}));
  if(r.id!==id)throw Error("INVALID_RECEIPT");
}
