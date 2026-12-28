-- After 0002_review_ledger.sql. No private payload, identity, URL or free-text errors.
CREATE TABLE IF NOT EXISTS review_attempts (
  job_id TEXT NOT NULL REFERENCES review_jobs(id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL CHECK(attempt BETWEEN 1 AND 8),
  channel TEXT NOT NULL CHECK(channel IN ('web','mcp','guest')),
  phase TEXT NOT NULL CHECK(phase IN ('quality','match')),
  provider TEXT NOT NULL CHECK(provider IN ('fixture','jev')),
  model_digest TEXT NOT NULL,
  rubric TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('success','timeout','cancelled','invalid','failed')),
  elapsed_ms INTEGER NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cache_tokens INTEGER,
  estimated_usd_micros INTEGER,
  billed_usd_micros INTEGER,
  rate_digest TEXT,
  recorded_at INTEGER NOT NULL,
  PRIMARY KEY(job_id,attempt)
);
CREATE INDEX IF NOT EXISTS review_attempts_time ON review_attempts(recorded_at);
