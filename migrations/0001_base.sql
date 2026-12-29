CREATE TABLE IF NOT EXISTS workspaces (
 uid TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS revisions (
 uid TEXT, draft TEXT, revision INTEGER, data TEXT,
 PRIMARY KEY(uid,draft,revision)
);
CREATE TABLE IF NOT EXISTS publications (
 slug TEXT PRIMARY KEY, uid TEXT, draft TEXT, revision INTEGER
);
CREATE TABLE IF NOT EXISTS published_pdf_artifacts (
 id TEXT PRIMARY KEY, uid TEXT NOT NULL, draft TEXT NOT NULL, revision INTEGER NOT NULL,
 pdf BLOB NOT NULL, created_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS update_workspace AFTER UPDATE ON workspaces BEGIN
 DELETE FROM revisions WHERE uid=new.uid AND draft NOT IN (SELECT json_extract(value,'$.id') FROM json_each(new.data,'$.drafts'));
 INSERT OR IGNORE INTO revisions SELECT new.uid,json_extract(value,'$.id'),json_extract(value,'$.revision'),value FROM json_each(new.data,'$.drafts');
 DELETE FROM publications WHERE uid=new.uid;
 INSERT INTO publications SELECT json_extract(value,'$.slug'),new.uid,json_extract(value,'$.id'),json_extract(value,'$.publishedRevision') FROM json_each(new.data,'$.drafts') WHERE json_extract(value,'$.slug') IS NOT NULL;
END;

-- Additive metadata only. Do not backfill unknown historical save times.
-- Inserting an immutable revision in the workspace CAS records the same
-- transaction's time; subsequent publication/metadata updates never change it.
CREATE TABLE IF NOT EXISTS revision_times (
 uid TEXT NOT NULL, draft TEXT NOT NULL, revision INTEGER NOT NULL, saved_at INTEGER NOT NULL,
 PRIMARY KEY(uid,draft,revision)
);
CREATE TRIGGER IF NOT EXISTS insert_revision_time AFTER INSERT ON revisions BEGIN
 INSERT OR IGNORE INTO revision_times(uid,draft,revision,saved_at)
 VALUES(new.uid,new.draft,new.revision,CAST(strftime('%s','now') AS INTEGER)*1000);
END;
CREATE TRIGGER IF NOT EXISTS delete_revision_time AFTER DELETE ON revisions BEGIN
 DELETE FROM revision_times WHERE uid=old.uid AND draft=old.draft AND revision=old.revision;
END;
CREATE TABLE IF NOT EXISTS oauth_account_labels (
  uid TEXT PRIMARY KEY,
  label TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  redirects TEXT NOT NULL,
  allows_refresh INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- Only digests of codes and tokens are retained. Redemption and rotation
-- conditionally update a single grant so a concurrent exchange cannot win twice.
CREATE TABLE IF NOT EXISTS oauth_grants (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES oauth_clients(id),
  redirect_uri TEXT NOT NULL,
  resource TEXT NOT NULL,
  scope TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  code_hash TEXT UNIQUE,
  challenge TEXT NOT NULL,
  access_hash TEXT UNIQUE,
  access_expires_at INTEGER,
  refresh_hash TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS oauth_owner ON oauth_grants(uid, created_at);
CREATE INDEX IF NOT EXISTS oauth_expiry ON oauth_grants(expires_at);

CREATE TABLE IF NOT EXISTS oauth_used_refresh (
  hash TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE
);
CREATE TRIGGER IF NOT EXISTS oauth_track_rotation
AFTER UPDATE OF refresh_hash ON oauth_grants
WHEN OLD.refresh_hash IS NOT NULL AND OLD.refresh_hash IS NOT NEW.refresh_hash
BEGIN
  INSERT INTO oauth_used_refresh(hash, grant_id) VALUES (OLD.refresh_hash, OLD.id);
END;
