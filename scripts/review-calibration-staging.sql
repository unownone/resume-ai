-- Operator-only schema: apply ONLY to verified isolated preview D1 with explicit
-- authorization; never add to regular product migrations or production.
CREATE TABLE IF NOT EXISTS review_calibration_runs (
  id TEXT PRIMARY KEY,
  operator_digest TEXT NOT NULL,
  binding_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('ready','running','completed','failed')),
  claim_id TEXT,
  started_at INTEGER,
  updated_at INTEGER NOT NULL,
  report_json TEXT
);
