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
