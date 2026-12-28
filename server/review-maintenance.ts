import type { WorkerDatabase } from "./contracts.ts";
import { reapExpiredReservations } from "./review-ledger.ts";
import { reapGuestPrivacy } from "./review-guest.ts";

// No provider access, user input, raw resume or token. A scheduler invokes
// bounded recovery/retention, separate from request-triggered recovery.
export async function runReviewMaintenance(db:WorkerDatabase,now=Date.now()){
  const tables=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('review_jobs','review_guest_sessions','review_job_progress')").all<{name:string}>()).results;
  const names=new Set(tables.map(r=>r.name));
  if(!names.has("review_jobs"))return {ready:false,reaped:0,guestCleanup:false,guestResultsRemoved:0,terminalProgressRemoved:0};
  let reaped=await reapExpiredReservations(db,now,25);
  let guestResultsRemoved=0;
  if(names.has("review_guest_sessions")){
    // Opportunistic bounded cleanup. Two batches max per invocation, no
    // claim that physical deletion is instantaneous under backlog.
    for(let i=0;i<2;i++){
      const cleaned=await reapGuestPrivacy(db,now);
      reaped+=cleaned.reaped;
      guestResultsRemoved+=cleaned.guestResultsRemoved??0;
    }
  }
  let terminalProgressRemoved=0;
  if(names.has("review_job_progress")){
    const result=await db.prepare(`DELETE FROM review_job_progress WHERE job_id IN
      (SELECT p.job_id FROM review_job_progress p JOIN review_jobs j ON j.id=p.job_id
        WHERE j.status!='reserved' LIMIT 100)`).run();
    terminalProgressRemoved=Number(result.meta.changes);
  }
  return {ready:true,reaped,guestCleanup:names.has("review_guest_sessions"),guestResultsRemoved,terminalProgressRemoved};
}
