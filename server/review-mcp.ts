import { z } from "zod";
import { reviewAccountRequest, reviewAccountStart, reviewJobRef, reviewHistoryRequest, hostedReviewRoute } from "./review-hosted.ts";

export const REVIEW_SCOPE = "review";
export const reviewMcpTools = {
  review_quote: { path:"quote", description:"Quote an exact saved revision for hosted Jev quality review, or quality plus optional confirmed job match, with explicit consent; no model call. Omit job for quality only.", schema:reviewAccountRequest },
  review_start: { path:"start", description:"Run the quoted exact revision with explicit consent. May transmit its visible redacted evidence to Jev and spend one hosted credit.", schema:reviewAccountStart },
  review_status: { path:"status", description:"Read your private hosted review status and verified result.", schema:reviewJobRef },
  review_cancel: { path:"cancel", description:"Cancel your pending hosted review and release its reservation if not committed.", schema:reviewJobRef },
  review_history: { path:"history", description:"List private score summaries for exact saved revisions, with model/rubric/lens provenance.", schema:reviewHistoryRequest },
  review_usage: { path:"usage", description:"Read your daily shared web/MCP hosted review credit balance.", schema:z.strictObject({}) },
} as const;

// A previous read/write grant never authorizes remote evaluation or hosted
// credits. The OAuth issuer's new optional scope must be consented separately.
export const hasReviewScope = (scopes: string[]) => scopes.includes("read") && scopes.includes(REVIEW_SCOPE);
export async function invokeReviewMcp(auth: { uid:string; scopes:string[] }, tool: keyof typeof reviewMcpTools, args:unknown,
  origin:string, handler:ReturnType<typeof hostedReviewRoute>):Promise<Response> {
  if (!auth.uid || !hasReviewScope(auth.scopes)) return Response.json({error:"REVIEW_SCOPE_REQUIRED"},{status:403});
  const config = reviewMcpTools[tool];
  const parsed = config.schema.safeParse(args);
  if (!parsed.success) return Response.json({error:"INVALID_INPUT"},{status:400});
  // This request is a private in-process adapter, not a network request.
  // It uses the same account UID, consent schema, quote, ledger and gate.
  const request = new Request(origin+"/api/reviews/"+config.path,{method:"POST",headers:{
    Origin:origin,"Content-Type":"application/json"
  },body:JSON.stringify(parsed.data)});
  return handler(request,auth.uid);
}
