-- Opaque guest capability and rate limiter. Never store raw IP or token.
CREATE TABLE IF NOT EXISTS review_guest_sessions (
  token_digest TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS review_guest_sessions_expiry ON review_guest_sessions(expires_at);

CREATE TABLE IF NOT EXISTS review_guest_salts (
  day TEXT PRIMARY KEY,
  salt TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS review_guest_networks (
  day TEXT NOT NULL,
  network_digest TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY(day, network_digest)
);

-- Global finite free-allowance reserve, shared by web/MCP/guest. No automatic
-- time reset or refund: interrupted dispatch may already have used tokens.
CREATE TABLE IF NOT EXISTS review_provider_allowances (
  id TEXT PRIMARY KEY,
  max_calls INTEGER NOT NULL CHECK(max_calls>0),
  max_tokens INTEGER NOT NULL CHECK(max_tokens>0),
  reserved_calls INTEGER NOT NULL DEFAULT 0 CHECK(reserved_calls>=0),
  reserved_tokens INTEGER NOT NULL DEFAULT 0 CHECK(reserved_tokens>=0),
  CHECK(reserved_calls<=max_calls AND reserved_tokens<=max_tokens)
);
