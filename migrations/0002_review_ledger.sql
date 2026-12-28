-- Resume review credits. Apply with Wrangler D1 migrations; all identifiers are
-- opaque server values. Review payloads belong only in review_results.
CREATE TABLE IF NOT EXISTS review_credit_grants (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL,
  principal_kind TEXT NOT NULL CHECK (principal_kind IN ('account','guest')),
  source TEXT NOT NULL CHECK (source IN ('daily-free','guest-trial','future-purchase','future-subscription','admin-adjustment')),
  grant_key TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  expires_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE(principal_id, source, grant_key)
);
CREATE INDEX IF NOT EXISTS review_grants_available ON review_credit_grants(principal_id, expires_at, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS review_guest_trial_once ON review_credit_grants(source, grant_key) WHERE source='guest-trial';

CREATE TABLE IF NOT EXISTS review_jobs (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL,
  principal_kind TEXT NOT NULL CHECK (principal_kind IN ('account','guest')),
  idempotency_key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  canonical_key TEXT NOT NULL,
  needs_match INTEGER NOT NULL CHECK(needs_match IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('reserved','committed','released')),
  lease_token TEXT,
  lease_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  release_reason TEXT,
  UNIQUE(principal_id, principal_kind, idempotency_key)
);
CREATE INDEX IF NOT EXISTS review_jobs_canonical ON review_jobs(principal_id, canonical_key, status);
CREATE UNIQUE INDEX IF NOT EXISTS review_jobs_one_active_canonical ON review_jobs(principal_id, principal_kind, canonical_key) WHERE status = 'reserved';

CREATE TABLE IF NOT EXISTS review_credit_allocations (
  job_id TEXT PRIMARY KEY REFERENCES review_jobs(id),
  grant_id TEXT NOT NULL REFERENCES review_credit_grants(id),
  state TEXT NOT NULL CHECK (state IN ('reserved','committed','released')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS review_allocations_by_grant ON review_credit_allocations(grant_id, state);

-- Append-only accounting events. Corrections are compensating events; no
-- resume content, provider prompt, contact data or secrets are written here.
CREATE TABLE IF NOT EXISTS review_credit_events (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL,
  job_id TEXT,
  grant_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('grant','reserve','commit','release')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  created_at INTEGER NOT NULL,
  UNIQUE(job_id, kind)
);

-- Private verified result is committed in the same D1 batch as the debit.
CREATE TABLE IF NOT EXISTS review_results (
  job_id TEXT PRIMARY KEY REFERENCES review_jobs(id),
  principal_id TEXT NOT NULL,
  result_digest TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS review_guest_principal_once ON review_credit_grants(principal_id) WHERE source='guest-trial';
CREATE INDEX IF NOT EXISTS review_expired_leases ON review_jobs(lease_expires_at) WHERE status='reserved';
