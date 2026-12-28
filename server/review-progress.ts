import type { WorkerDatabase } from "./contracts.ts";
import type { ReviewIdentity } from "./review-ledger.ts";

const phases=["scanning","evaluating_quality","evaluating_match","verifying","committing"] as const;
export type ReviewPhase=typeof phases[number];
type Owner=Pick<ReviewIdentity,"principalId"|"principalKind">;
export async function setReviewPhase(db:WorkerDatabase,owner:Owner,jobId:string,leaseToken:string,phase:ReviewPhase,now=Date.now()){
  const index=phases.indexOf(phase);
  if(index<0)throw Error("INVALID_PHASE");
  const result=await db.prepare(`INSERT INTO review_job_progress(job_id,phase,phase_index,updated_at)
    SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM review_jobs WHERE id=? AND principal_id=? AND principal_kind=?
    AND status='reserved' AND lease_token=? AND lease_expires_at>?)
    ON CONFLICT(job_id) DO UPDATE SET phase=excluded.phase,phase_index=excluded.phase_index,updated_at=excluded.updated_at
    WHERE excluded.phase_index>=review_job_progress.phase_index`)
    .bind(jobId,phase,index,now,jobId,owner.principalId,owner.principalKind,leaseToken,now).run();
  if(Number(result.meta.changes)!==1)throw Error("LEASE_INVALID");
}
export async function readReviewPhase(db:WorkerDatabase,owner:Owner,jobId:string){
  const row=await db.prepare(`SELECT p.phase,p.updated_at FROM review_job_progress p JOIN review_jobs j ON p.job_id=j.id
    WHERE j.id=? AND j.principal_id=? AND j.principal_kind=? AND j.status='reserved'`)
    .bind(jobId,owner.principalId,owner.principalKind).first<{phase:ReviewPhase;updated_at:number}>();
  return row?{phase:row.phase,phaseUpdatedAt:row.updated_at}:null;
}
