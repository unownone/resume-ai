// Staging-only operator path. Fixed synthetic corpus, never accepts resume/JD
// content from a caller and cannot activate ordinary hosted product review.
import { z } from "zod";
import type { WorkerDatabase } from "./contracts.ts";
import { prepareGuestReviewSnapshot, freezeReviewLens } from "./review-source.ts";
import { reviewResume, RUBRIC_VERSION, PARSER_VERSION, type ReviewInput } from "./review-engine.ts";
import { systemOneJudge, SYSTEM_ONE_PROMPT, type SystemOneDiagnostic } from "./review-system-one.ts";
import { createJevTransport, HOSTED_REVIEW_MODEL, JevTransportUnavailable } from "./review-hosted-provider.ts";
import { reserveFreeProviderDispatch, MAX_SYSTEM_ONE_INPUT_TOKENS } from "./review-usage.ts";

export const CALIBRATION_V1_ID = "resume-ai-jev-calibration-2026-12-28-v1";
export const CALIBRATION_V2_ID = "resume-ai-jev-calibration-2026-12-29-v2";
export const CALIBRATION_V3_ID = "resume-ai-jev-calibration-2026-12-29-v3";
export const CALIBRATION_V4_ID = "resume-ai-jev-calibration-2026-12-29-v4";
export const CALIBRATION_V5_ID="resume-ai-jev-calibration-2026-12-29-v5";
export const CALIBRATION_V6_ID = "resume-ai-jev-calibration-2026-12-29-v6";
export const CALIBRATION_RUN_ID = "resume-ai-jev-calibration-2026-12-29-v7";
export function calibrationReadId(value:string|undefined) {
  return value===CALIBRATION_V1_ID||value===CALIBRATION_V2_ID||value===CALIBRATION_V3_ID||value===CALIBRATION_V4_ID||value===CALIBRATION_V5_ID||value===CALIBRATION_V6_ID||value===CALIBRATION_RUN_ID ? value : undefined;
}
export const STAGING_FIREBASE_PROJECT = "jobos-staging";
export const STAGING_D1_BINDING_ID = "6defa5f4-1ab4-43ff-94e6-467c2c951cf6";
export const CALIBRATION_ALLOWANCE = Object.freeze({
  id: CALIBRATION_RUN_ID, maxCalls: 16, maxInputTokens: 16 * MAX_SYSTEM_ONE_INPUT_TOKENS
});
const STANDARD_MAX_USD_MICROS = Math.ceil(CALIBRATION_ALLOWANCE.maxInputTokens * 0.042);
const APPROVAL_WINDOW_MS = 15 * 60_000;
const action = z.discriminatedUnion("action", [
  z.strictObject({action:z.literal("preflight"),runId:z.enum([CALIBRATION_V1_ID,CALIBRATION_V2_ID,CALIBRATION_V3_ID,CALIBRATION_V4_ID,CALIBRATION_V5_ID,CALIBRATION_V6_ID,CALIBRATION_RUN_ID])}),
  z.strictObject({action:z.literal("run"),runId:z.literal(CALIBRATION_RUN_ID),expiresAt:z.number().int().positive(),confirm:z.literal("RUN_SYNTHETIC_PROMO_ONLY")}),
]);
const response = (body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const digest = async (value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
export const calibrationOperatorDigest = (uid:string)=>digest("calibration-operator:"+uid);

const fixtureSpecs = [
  {
    id:"quality-only",
    expected:"A fictional resume without a job description gets verified document quality only, never a job-match score.",
    bullets:[
      "Operations engineer — fictional Maple Lab (2024–2026).",
      "Automated recurring report checks and documented failover steps; reduced manual review time from 40 to 15 minutes.",
      "Maintained a test suite for reporting changes and tracked incident follow-up."
    ],
    criteria:[]
  },
  {
    id:"junior-direct-evidence",
    expected:"Direct early-career TypeScript/SQL evidence should exceed mention-only match; quality is not years of experience.",
    bullets:[
      "Junior software engineer — fictional Acorn Labs (2025–2026).",
      "Built TypeScript HTTP APIs for a reporting service and added integration tests; reduced validation errors by 30%.",
      "Wrote SQL joins and indexes for daily reports, reducing query duration from 2 seconds to 500 ms.",
      "Owned service monitoring dashboards and triaged failures with senior engineering review."
    ],
    criteria:["Build TypeScript APIs","Use SQL in reporting workflows","Maintain service monitoring"]
  },
  {
    id:"junior-mention-only",
    expected:"Mention-only skills without demonstration should not match direct evidence.",
    bullets:[
      "Junior software engineer — fictional Acorn Labs (2025–2026).",
      "Skills: TypeScript, SQL, monitoring.",
      "Responsible for various tasks and other activities."
    ],
    criteria:["Build TypeScript APIs","Use SQL in reporting workflows","Maintain service monitoring"]
  },
  {
    id:"nonmatching-credential",
    expected:"A well-written engineering resume cannot establish an unmentioned clinical credential.",
    bullets:[
      "Staff software engineer — fictional Cedar Systems (2018–2026).",
      "Led design of a multi-tenant event pipeline across three engineering teams, processing 20 million synthetic events daily.",
      "Established release checks and on-call runbooks; incident recovery time fell from 45 to 20 minutes.",
      "Mentored four engineers and authored architecture decision records."
    ],
    criteria:["Hold a current registered nurse license","Provide direct patient care","Coordinate clinical handoffs"]
  },
  {
    id:"transferable-ambiguous",
    expected:"Adjacent Docker and Go experience should not establish a Kubernetes production ownership requirement.",
    bullets:[
      "Platform support engineer — fictional Birch Works (2023–2026).",
      "Built a Go service and maintained Docker development environments; wrote integration tests.",
      "Configured service dashboards, investigated production alerts and documented troubleshooting steps.",
      "Kubernetes is listed as a learning goal; no production ownership is claimed."
    ],
    criteria:["Own Kubernetes production clusters","Troubleshoot distributed services","Maintain operational handoffs"]
  },
  {
    id:"explicit-total-shortfall",
    expected:"An explicitly stated total of one year versus a three-year minimum is a genuine confirmed gap, unlike an omitted claim.",
    bullets:[
      "Backend engineer — fictional Willow Lab (2025–2026).",
      "Total of 1 year of Java backend production experience.",
      "Built and maintained Java HTTP services with integration tests and improved request validation.",
      "Documented operational runbooks and triaged service alerts with senior engineering review."
    ],
    criteria:["At least 3 years of Java backend production experience","Build Java HTTP services","Maintain service monitoring and runbooks"]
  }
] as const;
async function fixture(spec:typeof fixtureSpecs[number]):Promise<ReviewInput> {
  const revision = await prepareGuestReviewSnapshot({children:[
    {id:"section",type:"section",text:"Experience",children:spec.bullets.map((text,i)=>({id:"bullet"+i,type:"paragraph",text}))}
  ]});
  if(!spec.criteria.length)return {revision};
  const text = spec.criteria.join("\n");
  let at=0;
  const job = await freezeReviewLens({confirmed:true,text,criteria:spec.criteria.map((part,i)=>{
    const start=at;at+=part.length+1;return {id:"criterion"+i,start,end:start+part.length,
      dimension:i===0?"mandatory_requirements":i===1?"core_responsibilities":"level_and_scope_alignment"};
  })});
  return {revision,job};
}
type CalibrationRow = {state:string;expires_at:number;report_json:string|null};
type CalibrationEnv = {DB: WorkerDatabase; FIREBASE_PROJECT?:string; TYPESAFE_API_KEY?:string; REVIEW_CALIBRATION_RUN_ID?:string; REVIEW_CALIBRATION_BINDING_ID?:string};
type CalibrationDiagnostic = SystemOneDiagnostic | {
  stage: "fixture" | "quality" | "match" | "result";
  code: "fixture_unavailable" | "engine_validation" | "incomplete_result";
};
type CaseSummary = {id:string; expected:string; qualityScore:number|null; matchScore:number|null; evidenceAndOutcomesRating:number|null;
  criticalRequirementStatus:string; criterionRatings?:{itemIndex:number;rating:number;state:string;sourceCount:number}[]; explicitTotalSourceVerified?:boolean; artifactStatus:string; elapsedMs:number; inputTokens:number|null; outputTokens:number|null; calls:number; status:"verified"|"failed"; diagnostic?:CalibrationDiagnostic};
type CalibrationReport = {runId:string; model:string; rubric:string; parser:string; prompt:string; reservedMaxInputTokens:number;
  maxCalls:number; standardMaxUsdMicros:number; observedListRateEstimateUsdMicros:number; reservedCalls:number; meteredInputTokens:number; meteredOutputTokens:number; unmeteredCalls:number;
  billedUsdMicros:null; cases:CaseSummary[]; sanityChecks:{name:string;pass:boolean}[];
  status:"completed"|"failed"; failure?:string; independentHumanCalibration:false};

async function runFixedCalibration(db:WorkerDatabase, key:string, signal:AbortSignal, fetcher?:typeof fetch):Promise<CalibrationReport> {
  const transport=createJevTransport(key,fetcher);
  const cases:CaseSummary[]=[];
  // The first reservation is committed atomically with the operator claim.
  let reservedCalls=1,meteredCalls=0,meteredInputTokens=0,meteredOutputTokens=0;
  let firstReservationUsed=false;
  let failure:string|undefined;
  for(const spec of fixtureSpecs) {
    const began=Date.now();
    let inputTokens=0,outputTokens=0,calls=0,caseFailure:string|undefined;
    let diagnostic:CalibrationDiagnostic|undefined;
    let stage:CalibrationDiagnostic["stage"]="fixture";
    try {
      const input=await fixture(spec);
      const judge=systemOneJudge({model:HOSTED_REVIEW_MODEL,mode:"hosted",signal,
        onDiagnostic: value=>{diagnostic=value;},
        evaluate:async(request,abortSignal)=>{
          if(abortSignal.aborted||caseFailure) throw Error("CALIBRATION_STOPPED");
          if(!firstReservationUsed) firstReservationUsed=true;
          else {
            try { await reserveFreeProviderDispatch(db,CALIBRATION_ALLOWANCE); }
            catch {caseFailure="provider-budget-exhausted";throw Error("CALIBRATION_STOPPED");}
            reservedCalls++;
          }
          calls++;
          try {
            const result=await transport(request,abortSignal);
            inputTokens+=result.usage.input_tokens;outputTokens+=result.usage.output_tokens;
            meteredCalls++;meteredInputTokens+=result.usage.input_tokens;meteredOutputTokens+=result.usage.output_tokens;
            return result;
          } catch(error) {
            caseFailure=error instanceof JevTransportUnavailable&&error.status===402?"free-credit-exhausted":
              error instanceof JevTransportUnavailable&&error.status===429?"provider-rate-limited":"provider-failed";
            throw Error("CALIBRATION_STOPPED");
          }
        }
      });
      // Distinguish the adapter's sanitized decision from a later engine
      // verification failure without retaining any raw provider payload.
      stage="quality";
      const result=await reviewResume(input,{
        evaluateQuality:request=>judge.evaluateQuality(request),
        evaluateMatch:request=>{stage="match";return judge.evaluateMatch!(request);},
      });
      stage="result";
      if(result.status!=="complete" || result.quality.score===null || (input.job ? result.match?.score==null : result.match!==null))
        throw Error("CALIBRATION_INVALID");
      // Fixed fictional case: prove the confirmed gap cites the literal total
      // shortfall, not merely a nearby project or unrelated exact block.
      const explicitTotalSourceVerified=spec.id==="explicit-total-shortfall"?(()=>{
        const a=result.match?.dimensions.flatMap(d=>d.assessments??[]).find(a=>a.id===input.job?.criteria[0].id);
        const exact=input.revision.blocks.find(b=>b.text===spec.bullets[1]);const e=a?.evidence[0];
        return Boolean(calls===3&&a?.state==="demonstrated_below_minimum"&&a.evidence.length===1&&exact&&e?.blockId===exact.id&&e.start===0&&e.end===exact.text.length&&e.quote===exact.text);
      })():undefined;
      cases.push({id:spec.id,expected:spec.expected,qualityScore:result.quality.score,matchScore:result.match?.score??null,
        evidenceAndOutcomesRating:result.quality.dimensions.find(d=>d.id==="evidence_and_outcomes")?.rating??null,
        criticalRequirementStatus:result.criticalRequirementStatus,...(input.job&&{criterionRatings:input.job.criteria.map((c,itemIndex)=>{const a=result.match!.dimensions.flatMap(d=>d.assessments??[]).find(a=>a.id===c.id)!;return {itemIndex,rating:a.rating!,state:a.state??"supported",sourceCount:a.evidence.length};})}),artifactStatus:result.artifactIntegrity.status,...(explicitTotalSourceVerified!==undefined&&{explicitTotalSourceVerified}),
        elapsedMs:Date.now()-began,inputTokens,outputTokens,calls,status:"verified"});
    } catch {
      // Any unavailable/malformed/uncertain provider result stops the entire
      // one-shot run. Never fabricate scores or continue after 402.
      failure=caseFailure??(signal.aborted?"cancelled":"invalid-or-incomplete-review");
      const detail:CalibrationDiagnostic|undefined=failure==="invalid-or-incomplete-review"?
        diagnostic??{stage,code:stage==="fixture"?"fixture_unavailable":stage==="result"?"incomplete_result":"engine_validation"}:undefined;
      cases.push({id:spec.id,expected:spec.expected,qualityScore:null,matchScore:null,
        evidenceAndOutcomesRating:null,criticalRequirementStatus:"not_evaluable",artifactStatus:"unverified",
        elapsedMs:Date.now()-began,inputTokens:calls?inputTokens||null:null,outputTokens:calls?outputTokens||null:null,calls,status:"failed",...(detail&&{diagnostic:detail})});
      break;
    }
  }
  const [qualityOnly,strong,weak,nonmatch,transfer,shortfall]=cases;
  const sanityChecks=[
    {name:"all cases have complete exact-evidence scores",pass:cases.length===fixtureSpecs.length&&cases.every(c=>c.status==="verified")},
    {name:"quality-only returns quality, no match and exactly one call",pass:qualityOnly?.status==="verified"&&qualityOnly.qualityScore!==null&&qualityOnly.matchScore===null&&qualityOnly.calls===1&&qualityOnly.criticalRequirementStatus==="none_declared"},
    {name:"matched cases use two atomic calls or three with independent negative verification; every reservation accounted",pass:cases.length===fixtureSpecs.length&&cases.slice(1).every(c=>c.status==="verified"&&(c.calls===2||c.calls===3))&&reservedCalls===cases.reduce((n,c)=>n+c.calls,0)&&reservedCalls>=11&&reservedCalls<=CALIBRATION_ALLOWANCE.maxCalls},
    {name:"direct evidence improves job match vs mention only",pass:strong?.matchScore!=null&&weak?.matchScore!=null&&strong.matchScore>weak.matchScore},
    {name:"visible SQL mention remains a supported mention, not manufactured absence",pass:weak?.status==="verified"&&weak.criterionRatings?.[1]?.rating===1&&weak.criterionRatings[1].state==="supported"&&weak.criterionRatings[1].sourceCount===1},
    {name:"direct evidence improves evidence/outcome anchor",pass:strong?.evidenceAndOutcomesRating!=null&&weak?.evidenceAndOutcomesRating!=null&&strong.evidenceAndOutcomesRating>weak.evidenceAndOutcomesRating},
    {name:"unmentioned clinical license cannot be marked clear",pass:nonmatch?.status==="verified"&&["unresolved","not_evaluable"].includes(nonmatch.criticalRequirementStatus)&&nonmatch.criterionRatings?.[0]?.state==="not_evidenced"&&nonmatch.criterionRatings[0].rating===0&&nonmatch.criterionRatings[0].sourceCount===0},
    {name:"adjacent tools cannot establish production Kubernetes ownership",pass:transfer?.status==="verified"&&["unresolved","not_evaluable"].includes(transfer.criticalRequirementStatus)&&transfer.criterionRatings?.[0]?.state!=="demonstrated_below_minimum"&&(transfer.criterionRatings?.[0]?.rating??5)<=2},
    {name:"transferable handoff criterion is coherent and cannot cite fabricated evidence",pass:transfer?.status==="verified"&&transfer.criterionRatings?.[2]!==undefined&&((transfer.criterionRatings[2].state==="not_evidenced"&&transfer.criterionRatings[2].rating===0&&transfer.criterionRatings[2].sourceCount===0)||(transfer.criterionRatings[2].sourceCount>0&&transfer.criterionRatings[2].rating<=2))},
    {name:"explicit total one year versus required three is independently confirmed from exact source",pass:shortfall?.status==="verified"&&shortfall.criticalRequirementStatus==="gap"&&shortfall.criterionRatings?.[0]?.state==="demonstrated_below_minimum"&&shortfall.criterionRatings[0].rating<=2&&shortfall.explicitTotalSourceVerified===true},
    {name:"artifact status remains independently unverified",pass:cases.length===fixtureSpecs.length&&cases.every(c=>c.artifactStatus==="unverified")},
  ];
  return {runId:CALIBRATION_RUN_ID,model:HOSTED_REVIEW_MODEL,rubric:RUBRIC_VERSION,parser:PARSER_VERSION,prompt:SYSTEM_ONE_PROMPT,
    reservedMaxInputTokens:CALIBRATION_ALLOWANCE.maxInputTokens,maxCalls:CALIBRATION_ALLOWANCE.maxCalls,
    standardMaxUsdMicros:STANDARD_MAX_USD_MICROS,observedListRateEstimateUsdMicros:Math.ceil(meteredInputTokens*0.042),reservedCalls,meteredInputTokens,meteredOutputTokens,unmeteredCalls:reservedCalls-meteredCalls,billedUsdMicros:null,
    cases,sanityChecks,status:failure||sanityChecks.some(c=>!c.pass)?"failed":"completed",
    ...(failure&&{failure}),independentHumanCalibration:false};
}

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
    const budget=await env.DB.prepare("SELECT max_calls,max_tokens,reserved_calls,reserved_tokens FROM review_provider_allowances WHERE id=?")
      .bind(runId).first<{max_calls:number;max_tokens:number;reserved_calls:number;reserved_tokens:number}>();
    const appAllowanceReady=runId===CALIBRATION_RUN_ID&&(!budget||(budget.max_calls===CALIBRATION_ALLOWANCE.maxCalls&&
      budget.max_tokens===CALIBRATION_ALLOWANCE.maxInputTokens&&budget.reserved_calls===0&&budget.reserved_tokens===0));
    return {row,operator,appAllowanceReady,runId};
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
      maxCalls:runId===CALIBRATION_RUN_ID?CALIBRATION_ALLOWANCE.maxCalls:runId===CALIBRATION_V5_ID?13:(runId===CALIBRATION_V4_ID||runId===CALIBRATION_V6_ID)?9:8,maxReservedInputTokens:runId===CALIBRATION_RUN_ID?CALIBRATION_ALLOWANCE.maxInputTokens:runId===CALIBRATION_V5_ID?832000:(runId===CALIBRATION_V4_ID||runId===CALIBRATION_V6_ID)?576000:512000,
      standardMaxUsdMicros:runId===CALIBRATION_RUN_ID?STANDARD_MAX_USD_MICROS:runId===CALIBRATION_V5_ID?34944:(runId===CALIBRATION_V4_ID||runId===CALIBRATION_V6_ID)?24192:21504,...(row.report_json&&{report:JSON.parse(row.report_json)})});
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

// Both authorized transports converge on the same atomic one-shot claim.
export async function calibrationStart(env:CalibrationEnv,uid:string,signal:AbortSignal,expectedExpiry:number,fetcher?:typeof fetch) {
  if(env.FIREBASE_PROJECT!==STAGING_FIREBASE_PROJECT||env.REVIEW_CALIBRATION_RUN_ID!==CALIBRATION_RUN_ID||
     env.REVIEW_CALIBRATION_BINDING_ID!==STAGING_D1_BINDING_ID) return response({error:"NOT_FOUND"},404);
  if(!uid)return response({error:"AUTH_REQUIRED"},401);
  let phase: "validation" | "claim" | "dispatch" = "validation";
  try {
    const now=Date.now();
    const checked=await readCalibration(env,uid);
    if(!checked)return response({error:"NOT_FOUND"},404);
    const {row,operator}=checked;
    if(!env.TYPESAFE_API_KEY?.trim()||row.expires_at!==expectedExpiry||row.expires_at<=now||row.expires_at>now+APPROVAL_WINDOW_MS)
      return response({error:"CALIBRATION_NOT_AUTHORIZED"},403);
    // Atomic one-shot claim AND first full-context reservation in one D1
    // batch. Unique claim nonce fences concurrent starts. A lost request
    // never reclaims or retries. The cap and unused state are checked inside
    // the same transaction, not inferred from the earlier preflight read.
    const claimId=crypto.randomUUID();
    phase="claim";
    const claimed=await env.DB.batch([
      env.DB.prepare(`UPDATE review_calibration_runs SET state='running',claim_id=?,started_at=?,updated_at=?
        WHERE id=? AND operator_digest=? AND binding_id=? AND state='ready' AND expires_at=? AND expires_at>? AND expires_at<=?
        AND (NOT EXISTS(SELECT 1 FROM review_provider_allowances WHERE id=?) OR EXISTS(
          SELECT 1 FROM review_provider_allowances WHERE id=? AND max_calls=? AND max_tokens=? AND reserved_calls=0 AND reserved_tokens=0))`)
        .bind(claimId,now,now,CALIBRATION_RUN_ID,operator,STAGING_D1_BINDING_ID,expectedExpiry,now,now+APPROVAL_WINDOW_MS,
          CALIBRATION_ALLOWANCE.id,CALIBRATION_ALLOWANCE.id,CALIBRATION_ALLOWANCE.maxCalls,CALIBRATION_ALLOWANCE.maxInputTokens),
      env.DB.prepare(`INSERT INTO review_provider_allowances(id,max_calls,max_tokens)
        SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM review_calibration_runs WHERE id=? AND claim_id=? AND state='running')
        ON CONFLICT(id) DO NOTHING`).bind(CALIBRATION_ALLOWANCE.id,CALIBRATION_ALLOWANCE.maxCalls,CALIBRATION_ALLOWANCE.maxInputTokens,CALIBRATION_RUN_ID,claimId),
      env.DB.prepare(`UPDATE review_provider_allowances SET reserved_calls=1,reserved_tokens=?
        WHERE id=? AND max_calls=? AND max_tokens=? AND reserved_calls=0 AND reserved_tokens=0
        AND EXISTS(SELECT 1 FROM review_calibration_runs WHERE id=? AND claim_id=? AND state='running')`)
        .bind(MAX_SYSTEM_ONE_INPUT_TOKENS,CALIBRATION_ALLOWANCE.id,CALIBRATION_ALLOWANCE.maxCalls,CALIBRATION_ALLOWANCE.maxInputTokens,CALIBRATION_RUN_ID,claimId),
    ]);
    if(!Array.isArray(claimed)||Number(claimed[0]?.meta?.changes)!==1)
      return response({error:"CALIBRATION_ALREADY_CLAIMED_OR_BUDGET_UNAVAILABLE"},409);
    // Unexpected incomplete claim/reservation: no dispatch; leave claimed
    // one-shot fenced rather than attempt a retry.
    if(Number(claimed[2]?.meta?.changes)!==1)return response({error:"CALIBRATION_NOT_AUTHORIZED"},403);
    phase="dispatch";
    const report=await runFixedCalibration(env.DB,env.TYPESAFE_API_KEY,signal,fetcher);
    await env.DB.prepare("UPDATE review_calibration_runs SET state=?,report_json=?,updated_at=? WHERE id=? AND state='running' AND claim_id=?")
      .bind(report.status,JSON.stringify(report),Date.now(),CALIBRATION_RUN_ID,claimId).run();
    return response(report);
  } catch(error) {
    // Only the first two phases can guarantee no provider invocation by this request.
    // A rejected batch may have committed. Never invite replay or expose D1 details.
    if(phase==="claim")return response({error:"CALIBRATION_CLAIM_UNCONFIRMED"},503);
    if(phase==="validation"){
      if(error instanceof z.ZodError||error instanceof SyntaxError)return response({error:"INVALID_INPUT"},400);
      return response({error:"CALIBRATION_CHECK_UNAVAILABLE"},503);
    }
    return response({error:"CALIBRATION_UNAVAILABLE"},503);
  }
}
