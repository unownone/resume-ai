// Staging-only operator path. Fixed synthetic corpus, never accepts resume/JD
// content from a caller and cannot activate ordinary hosted product review.
import { z } from "zod";
import type { WorkerDatabase } from "./contracts.ts";
import { HOSTED_REVIEW_MODEL } from "./review-hosted-provider.ts";
export const CALIBRATION_V1_ID = "resume-ai-jev-calibration-2026-12-28-v1";
export const CALIBRATION_V2_ID = "resume-ai-jev-calibration-2026-12-29-v2";
export const CALIBRATION_V6_ID = "resume-ai-jev-calibration-2026-12-29-v6";
export const CALIBRATION_V5_ID = "resume-ai-jev-calibration-2026-12-29-v5";
export const CALIBRATION_V4_ID = "resume-ai-jev-calibration-2026-12-29-v4";
export const CALIBRATION_RUN_ID = "resume-ai-jev-calibration-2026-12-29-v3";
export function calibrationReadId(value:string|undefined) {
  return value===CALIBRATION_V1_ID||value===CALIBRATION_V2_ID||value===CALIBRATION_RUN_ID||value===CALIBRATION_V4_ID||value===CALIBRATION_V5_ID||value===CALIBRATION_V6_ID ? value : undefined;
}
export const STAGING_FIREBASE_PROJECT = "jobos-staging";
export const STAGING_D1_BINDING_ID = "6defa5f4-1ab4-43ff-94e6-467c2c951cf6";
export const CALIBRATION_ALLOWANCE = Object.freeze({
  id: CALIBRATION_RUN_ID, maxCalls: 8, maxInputTokens: 512000
});

const action = z.discriminatedUnion("action", [
  z.strictObject({action:z.literal("preflight"),runId:z.enum([CALIBRATION_V1_ID,CALIBRATION_V2_ID,CALIBRATION_RUN_ID,CALIBRATION_V4_ID,CALIBRATION_V5_ID,CALIBRATION_V6_ID])}),
  z.strictObject({action:z.literal("run"),runId:z.literal(CALIBRATION_RUN_ID),expiresAt:z.number().int().positive(),confirm:z.literal("RUN_SYNTHETIC_PROMO_ONLY")}),
]);
const response = (body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const digest = async (value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
export const calibrationOperatorDigest = (uid:string)=>digest("calibration-operator:"+uid);

type CalibrationRow = {state:string;expires_at:number;report_json:string|null};
type CalibrationEnv = {DB: WorkerDatabase; FIREBASE_PROJECT?:string; TYPESAFE_API_KEY?:string; REVIEW_CALIBRATION_RUN_ID?:string; REVIEW_CALIBRATION_BINDING_ID?:string};

async function readCalibration(env:CalibrationEnv,uid:string) {
    const runId=calibrationReadId(env.REVIEW_CALIBRATION_RUN_ID);
    if(!runId)return null;
    const operator=await calibrationOperatorDigest(uid);
    const row=await env.DB.prepare(`SELECT state,expires_at,report_json FROM review_calibration_runs
      WHERE id=? AND operator_digest=? AND binding_id=?`).bind(runId,operator,STAGING_D1_BINDING_ID).first<CalibrationRow>();
    if(!row)return null;
    // Read-only proof that the actual isolated D1 has the allowance table
    // and no previous reservation for this immutable run. Do not expose
    // other budget rows or their state. An absent table fails closed.
    await env.DB.prepare("SELECT max_calls,max_tokens,reserved_calls,reserved_tokens FROM review_provider_allowances WHERE id=?").bind(runId).first();
    return {row,operator,appAllowanceReady:false,runId};
}

// Called only after staging gates and verified Firebase auth. No request
// body, caller-controlled action, reservation, or transport in this path.
export async function calibrationPreflight(env:CalibrationEnv,uid:string) {
  if(env.FIREBASE_PROJECT!==STAGING_FIREBASE_PROJECT||!calibrationReadId(env.REVIEW_CALIBRATION_RUN_ID)||
     env.REVIEW_CALIBRATION_BINDING_ID!==STAGING_D1_BINDING_ID) return response({error:"NOT_FOUND"},404);
  if(!uid)return response({error:"AUTH_REQUIRED"},401);
  const checked=await readCalibration(env,uid);
  if(!checked)return response({error:"OPERATOR_UNAVAILABLE"},404);
  const {row,appAllowanceReady,runId}=checked;
  return response({runId,model:HOSTED_REVIEW_MODEL,appAllowanceReady,
      keyPresent:Boolean(env.TYPESAFE_API_KEY?.trim()),state:row.state,expiresAt:row.expires_at,
      maxCalls:runId===CALIBRATION_V5_ID?13:(runId===CALIBRATION_V4_ID||runId===CALIBRATION_V6_ID)?9:8,maxReservedInputTokens:runId===CALIBRATION_V5_ID?832000:(runId===CALIBRATION_V4_ID||runId===CALIBRATION_V6_ID)?576000:512000,
      standardMaxUsdMicros:runId===CALIBRATION_V5_ID?34944:(runId===CALIBRATION_V4_ID||runId===CALIBRATION_V6_ID)?24192:21504,...(row.report_json&&{report:JSON.parse(row.report_json)})});
}

// Must be called with UID supplied by existing verified Firebase owner auth.
// The D1 row is a one-shot operator authorization provisioned ONLY on preview
// after explicit approval; not a secret or browser activation flag.
export async function calibrationOperator(req:Request,env:CalibrationEnv,uid:string,fetcher?:typeof fetch) {
  if(env.FIREBASE_PROJECT!==STAGING_FIREBASE_PROJECT||!calibrationReadId(env.REVIEW_CALIBRATION_RUN_ID)||
     env.REVIEW_CALIBRATION_BINDING_ID!==STAGING_D1_BINDING_ID) return response({error:"NOT_FOUND"},404);
  if(!uid) return response({error:"AUTH_REQUIRED"},401);
  if(req.method!=="POST") return response({error:"METHOD_NOT_ALLOWED"},405);
  if(req.headers.get("Origin")!==new URL(req.url).origin) return response({error:"INVALID_ORIGIN"},403);
  try {
    // Strict small request body. No arbitrary resume, JD, model or URL.
    const reader=req.body?.getReader();if(!reader)return response({error:"INVALID_INPUT"},400);
    let length=0,text="";const decoder=new TextDecoder("utf8",{fatal:true});
    try {while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>1024)return response({error:"INVALID_INPUT"},400);
      text+=decoder.decode(part.value,{stream:true});}text+=decoder.decode();}
    finally {await reader.cancel().catch(()=>{});reader.releaseLock();}
    const args=action.parse(JSON.parse(text));
    if(args.runId!==env.REVIEW_CALIBRATION_RUN_ID)return response({error:"NOT_FOUND"},404);
    if(args.action==="preflight") return await calibrationPreflight(env,uid);
    return await calibrationStart(env,uid,req.signal,args.expiresAt,fetcher);
  } catch(error) {
    if(error instanceof z.ZodError||error instanceof SyntaxError)return response({error:"INVALID_INPUT"},400);
    return response({error:"CALIBRATION_CHECK_UNAVAILABLE"},503);
  }
}

// All historical IDs are permanently read-only. No provider, claim, or
// allowance code is reachable (even if an old row is reset externally).
export async function calibrationStart(env:CalibrationEnv,uid:string,_signal:AbortSignal,_expectedExpiry:number,_fetcher?:typeof fetch) {
  if(env.FIREBASE_PROJECT!==STAGING_FIREBASE_PROJECT||!calibrationReadId(env.REVIEW_CALIBRATION_RUN_ID)||env.REVIEW_CALIBRATION_BINDING_ID!==STAGING_D1_BINDING_ID)return response({error:"NOT_FOUND"},404);
  if(!uid)return response({error:"AUTH_REQUIRED"},401);
  try {
    if(!await readCalibration(env,uid))return response({error:"NOT_FOUND"},404);
    return response({error:"CALIBRATION_NOT_AUTHORIZED"},403);
  } catch { return response({error:"CALIBRATION_CHECK_UNAVAILABLE"},503); }
}
