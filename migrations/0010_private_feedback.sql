-- Private in-app feedback. No resume content, draft identifiers, or analytics
-- identifiers are accepted by this table's API contract.
CREATE TABLE IF NOT EXISTS private_feedback (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('feedback','bug','support')),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 1500),
  email TEXT CHECK(email IS NULL OR length(email) <= 254),
  screen TEXT CHECK(screen IS NULL OR screen IN ('resumes','editor','other')),
  build TEXT CHECK(build IS NULL OR build = 'workspace-v1'),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS private_feedback_created_at ON private_feedback(created_at);
