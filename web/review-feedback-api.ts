import { z } from "zod";
import { evidenceKey,type EvidenceLocation } from "../packages/review/evidence-identity.ts";
import type { ReviewTransport,ReviewTarget } from "./hosted-review-api.ts";
export type ReviewFeedbackRef={source:"hosted"|"local";id:string};
const loc=z.strictObject({blockId:z.string().min(1).max(120),start:z.number().int().nonnegative(),end:z.number().int().positive()}).refine(x=>x.end>x.start);
const item=z.strictObject({span:loc,ignored:z.boolean(),eventId:z.string().uuid().nullable()}).refine(x=>!x.ignored||x.eventId!==null);
export type FeedbackItem=z.infer<typeof item>;
const availability=z.discriminatedUnion("available",[z.strictObject({available:z.literal(false)}),z.strictObject({available:z.literal(true),items:z.array(item).max(512)})]);
export async function fetchReviewFeedback(transport:ReviewTransport,review:ReviewFeedbackRef,target:ReviewTarget,spans:ReadonlySet<string>){
  const r=availability.parse(await transport("feedback/list",{review,target}));
  if(!r.available)return r;
  const keys=r.items.map(i=>evidenceKey(i.span));
  if(keys.some(k=>!spans.has(k))||new Set(keys).size!==keys.length)throw Error("INVALID_FEEDBACK_RESPONSE");
  return r;
}
export async function writeReviewFeedback(transport:ReviewTransport,review:ReviewFeedbackRef,target:ReviewTarget,span:EvidenceLocation,ignored:boolean,expectedEventId:string|null,requestId=crypto.randomUUID()){
  const body={review,target,span:{blockId:span.blockId,start:span.start,end:span.end},action:ignored?"ignore":"restore",requestId,expectedEventId};
  const r=z.strictObject({state:item,replayed:z.boolean()}).parse(await transport("feedback/action",body));
  if(evidenceKey(r.state.span)!==evidenceKey(span))throw Error("INVALID_FEEDBACK_RESPONSE");
  return r.state;
}
