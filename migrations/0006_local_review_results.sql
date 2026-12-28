-- Account-confirmed local BYOK results are separate from hosted reviews and
-- never create a credit grant, allocation, hosted job or provider usage.
CREATE TABLE IF NOT EXISTS local_review_results (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  result_digest TEXT NOT NULL,
  revision_hash TEXT NOT NULL,
  lens_hash TEXT,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(uid,draft_id,revision,result_digest)
);
CREATE INDEX IF NOT EXISTS local_review_results_owner ON local_review_results(uid,draft_id,created_at DESC,id DESC);
-- Existing workspace deletion removes its immutable revisions. Remove their
-- private imported results in the same transaction, not in a background job.
CREATE TRIGGER IF NOT EXISTS delete_revision_local_reviews AFTER DELETE ON revisions BEGIN
  DELETE FROM local_review_results WHERE uid=old.uid AND draft_id=old.draft AND revision=old.revision;
END;
