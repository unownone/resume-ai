-- Non-content progress only. The existing review_jobs status/lease remains
-- authoritative for cancellation, settlement and recovery.
CREATE TABLE IF NOT EXISTS review_job_progress (
  job_id TEXT PRIMARY KEY REFERENCES review_jobs(id),
  phase TEXT NOT NULL CHECK(phase IN ('scanning','evaluating_quality','evaluating_match','verifying','committing')),
  phase_index INTEGER NOT NULL CHECK(phase_index BETWEEN 0 AND 4),
  updated_at INTEGER NOT NULL
);
