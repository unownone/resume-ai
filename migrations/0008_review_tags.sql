-- Private owner decisions for exact, deterministic review skill proposals.
-- No source text, quotes, job description, score, or provider metadata is kept.
CREATE TABLE IF NOT EXISTS review_tag_decisions (
  event_order INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  uid TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  review_source TEXT NOT NULL CHECK(review_source IN ('hosted','local')),
  review_id TEXT NOT NULL,
  result_digest TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  proposal_id TEXT NOT NULL,
  span_key TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('approve','dismiss','reset')),
  request_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  previous_event_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(uid,draft_id,review_source,review_id,request_id)
);
CREATE INDEX IF NOT EXISTS review_tag_decision_latest
  ON review_tag_decisions(uid,draft_id,review_source,review_id,result_digest,proposal_id,event_order DESC);

-- Explicit user intent is independent from review-derived evidence decisions.
CREATE TABLE IF NOT EXISTS review_tag_target_events (
  event_order INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  uid TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  targets_json TEXT NOT NULL,
  request_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  previous_event_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(uid,draft_id,request_id)
);
CREATE INDEX IF NOT EXISTS review_tag_targets_latest
  ON review_tag_target_events(uid,draft_id,event_order DESC);
CREATE TRIGGER IF NOT EXISTS clear_superseded_review_targets AFTER INSERT ON review_tag_target_events BEGIN
  UPDATE review_tag_target_events SET targets_json='[]' WHERE uid=new.uid AND draft_id=new.draft_id AND event_order<>new.event_order AND targets_json<>'[]';
END;
CREATE TRIGGER IF NOT EXISTS delete_hosted_review_tags AFTER DELETE ON review_results BEGIN
  DELETE FROM review_tag_decisions WHERE review_source='hosted' AND review_id=old.job_id;
END;
CREATE TRIGGER IF NOT EXISTS delete_local_review_tags AFTER DELETE ON local_review_results BEGIN
  DELETE FROM review_tag_decisions WHERE review_source='local' AND review_id=old.id AND uid=old.uid;
END;
CREATE TRIGGER IF NOT EXISTS delete_revision_review_tags AFTER DELETE ON revisions BEGIN
  DELETE FROM review_tag_decisions WHERE uid=old.uid AND draft_id=old.draft AND revision=old.revision;
END;

-- Draft deletion also clears the independent owner target stream.
CREATE TRIGGER IF NOT EXISTS delete_review_tags_with_draft AFTER UPDATE OF data ON workspaces BEGIN
  DELETE FROM review_tag_decisions WHERE uid=new.uid AND NOT EXISTS (
    SELECT 1 FROM json_each(new.data,'$.drafts') d WHERE json_extract(d.value,'$.id')=review_tag_decisions.draft_id
  );
  DELETE FROM review_tag_target_events WHERE uid=new.uid AND NOT EXISTS (
    SELECT 1 FROM json_each(new.data,'$.drafts') d WHERE json_extract(d.value,'$.id')=review_tag_target_events.draft_id
  );
END;
CREATE TRIGGER IF NOT EXISTS delete_workspace_review_tags AFTER DELETE ON workspaces BEGIN
  DELETE FROM review_tag_decisions WHERE uid=old.uid;
  DELETE FROM review_tag_target_events WHERE uid=old.uid;
END;
