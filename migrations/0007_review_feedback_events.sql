-- Owner-confirmed evidence dismissal/restoration. No review scores, source
-- excerpts, job text, provider keys or usage are stored here.
CREATE TABLE IF NOT EXISTS review_feedback_events (
  event_order INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  uid TEXT NOT NULL,
  review_source TEXT NOT NULL CHECK(review_source IN ('hosted','local')),
  review_id TEXT NOT NULL,
  result_digest TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  span_key TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('ignore','restore')),
  request_id TEXT NOT NULL,
  previous_event_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(uid,review_source,review_id,request_id)
);
CREATE INDEX IF NOT EXISTS review_feedback_latest ON review_feedback_events(uid,review_source,review_id,result_digest,span_key,event_order DESC);
CREATE INDEX IF NOT EXISTS review_feedback_revision ON review_feedback_events(uid,draft_id,revision);
CREATE TRIGGER IF NOT EXISTS delete_hosted_review_feedback AFTER DELETE ON review_results BEGIN
  DELETE FROM review_feedback_events WHERE review_source='hosted' AND review_id=old.job_id;
END;
CREATE TRIGGER IF NOT EXISTS delete_local_review_feedback AFTER DELETE ON local_review_results BEGIN
  DELETE FROM review_feedback_events WHERE review_source='local' AND review_id=old.id AND uid=old.uid;
END;
CREATE TRIGGER IF NOT EXISTS delete_revision_feedback AFTER DELETE ON revisions BEGIN
  DELETE FROM review_feedback_events WHERE uid=old.uid AND draft_id=old.draft AND revision=old.revision;
END;
