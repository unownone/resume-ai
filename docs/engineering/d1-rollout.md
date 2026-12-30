# D1 startup migrations (IKR-86)

Resume AI uses the existing Worker D1 binding. The first database-backed request in a cold Worker isolate verifies the canonical schema, creates any missing reviewed objects in one atomic D1 batch, and verifies the result before serving database-backed traffic. Cloudflare Workers does not expose a separate process-start hook. Static pages and non-writing capability/calibration probes retain their existing behavior. A failure returns a retryable 503, never a partially initialized database; regular cold requests retry safely. Scheduled maintenance also waits for initialization.

No Cloudflare API token, GitHub deployment credential, environment flag, separate app, or post-deployment operator run is required. Cloudflare Git deployment remains the normal build/deploy mechanism. The legacy guarded GitHub deployment workflow has been removed to avoid two migration owners. The old enable variables and environment credentials are no longer needed. Do not auto-revert the database.

## Authoring migrations

Add a contiguous SQL file under `migrations/`, restricted to additive idempotent CREATE TABLE/INDEX statements; historic audited 0001–0008 include pinned triggers. Run:

```sh
python3 scripts/generate-startup-schema.py
python3 scripts/generate-startup-schema.py --check
python3 -m unittest discover -s scripts -p test_d1_migrate.py
node --test server/startup-schema.test.mjs
```

Commit the generated manifest with the migration. CI checks exact reproducibility against SQLite and tests atomicity, concurrency, fresh/legacy/already-migrated databases, drift and retry behavior. The manifest is derived solely from canonical migration files; no data/backfills, ALTER/DROP, operator-only calibration schema, or arbitrary SQL from requests. Schema definitions (not just table names) are checked before and after changes. Existing Wrangler ledger entries are left untouched; startup completion is established by verified schema, not fabricated migration rows. An additive release may leave additional schema after rollback to an earlier Worker; never automatically remove it.

## Rollout

Deploy through normal Cloudflare Git builds. The first DB-backed request triggers the migration for that deployment's bound database, including isolated previews. Verify public and authenticated smoke and schema in production. On drift or failed initialization, preserve existing data, stop release activity, and investigate; use Time Travel only with explicit recovery approval. Review availability, provider quotas, authentication, and credentials are separate from schema initialization.
