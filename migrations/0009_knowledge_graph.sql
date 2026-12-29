-- Additive Personal Knowledge Graph index, relational token-prefix search,
-- reverse grounding lookup, and zero-billing Workers AI daily quota ledger (IKR-94 / IKR-99).
CREATE TABLE IF NOT EXISTS knowledge_nodes (
  uid TEXT NOT NULL,
  id TEXT NOT NULL,
  category TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'verified' CHECK(status IN ('verified','unverified')),
  source_kind TEXT NOT NULL DEFAULT 'manual',
  confidence REAL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  entities_json TEXT NOT NULL DEFAULT '[]',
  locked INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL CHECK(revision > 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(uid, id)
);
CREATE INDEX IF NOT EXISTS knowledge_nodes_category_status
  ON knowledge_nodes(uid, category, status);

CREATE TABLE IF NOT EXISTS knowledge_edges (
  uid TEXT NOT NULL,
  id TEXT NOT NULL,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  type TEXT NOT NULL,
  weight REAL,
  auto INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(uid, id),
  UNIQUE(uid, from_id, to_id, type)
);
CREATE INDEX IF NOT EXISTS knowledge_edges_from ON knowledge_edges(uid, from_id);
CREATE INDEX IF NOT EXISTS knowledge_edges_to ON knowledge_edges(uid, to_id);

CREATE TABLE IF NOT EXISTS knowledge_groundings (
  uid TEXT NOT NULL,
  draft_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  fact_id TEXT NOT NULL,
  fact_revision INTEGER,
  strength TEXT NOT NULL CHECK(strength IN ('strong','loose')),
  confidence REAL,
  origin TEXT,
  PRIMARY KEY(uid, draft_id, node_id, fact_id)
);
CREATE INDEX IF NOT EXISTS knowledge_groundings_fact
  ON knowledge_groundings(uid, fact_id);

CREATE TABLE IF NOT EXISTS knowledge_tokens (
  uid TEXT NOT NULL,
  fact_id TEXT NOT NULL,
  token TEXT NOT NULL,
  field TEXT NOT NULL,
  weight REAL NOT NULL,
  PRIMARY KEY(uid, fact_id, token, field)
);
CREATE INDEX IF NOT EXISTS knowledge_tokens_lookup
  ON knowledge_tokens(uid, token);

CREATE TABLE IF NOT EXISTS knowledge_ai_usage (
  bucket_day TEXT NOT NULL,
  scope TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  neurons INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(bucket_day, scope)
);
