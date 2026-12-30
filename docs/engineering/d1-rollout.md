# D1 migration and deployment (IKR-86)

JobOS builds first, runs a serialized migration job, and deploys only on migration success. Resume AI now has the equivalent optional GitHub workflow. No migration or deployment is enabled merely by merging this change.

## Installation and cutover (owner authorization required)

1. Create/configure protected GitHub environments `resume-preview` and `resume-production`, restricted to main and with required owner approval where available. Each needs `CLOUDFLARE_ACCOUNT_ID` as an environment variable and the existing or newly authorized least-privilege `RESUME_D1_DEPLOY_TOKEN` secret. Preview needs D1 edit only, production also Workers Scripts edit (and applicable route permissions). Do not share secrets across fork workflows. Verify Cloudflare token scope; account-wide D1 edit is broader than a single DB.
2. Set repository variable `RESUME_PREVIEW_MIGRATIONS_ENABLED=true` only when approved, then manually dispatch **Guarded D1 migration and deployment** on main. This migrates only `resume-ai-preview` and verifies its schema; it does not deploy a Worker or spend review credits. Preview Workers continue to build via Cloudflare. Validate the already deployed synthetic test account on preview after migration.
3. After staging validation, get separate production cutover authorization. Disable Cloudflare automatic **production** Git deployments before enabling `RESUME_CF_GIT_AUTO_DEPLOY_DISABLED=true` and `RESUME_MANAGED_DEPLOY_ENABLED=true`; otherwise an independent deployment could bypass the gate. On the next successful Verify resume-ai main push the workflow checks exact current main, builds, applies and verifies migrations, and deploys. Branch previews may retain their existing Cloudflare workflow but never receive migration credentials.
4. Review workflow logs, Cloudflare deployment and production smoke. To stop rollout turn off the enable variable; do not restore automatic builds until the owner has chosen the rollback path. No migrations are reverted automatically. A failed migration blocks deploy; Wrangler records successful migrations and preserves a backup per the D1 CLI. Use the console's Time Travel point only following a separately authorized restore plan.

## Safety and reconciliation

The pinned base 0001 reproduces existing workspace/OAuth DDL. 0002–0008 are byte-hash pinned, immutable, idempotent existing review migrations. Before remote apply, canonical local SQLite schema is compared to every existing expected object; drift stops instead of silently accepting schema mismatch. On the manually bootstrapped staging DB the existing equivalent objects are safe no-ops; native Wrangler creates its own tracking ledger. The final schema and ordered `d1_migrations` entries are checked before deploy. The two dedicated Wrangler configs explicitly map the one expected UUID and are cross-checked against runtime configuration. New automated migrations must be contiguous and restricted to idempotent CREATE TABLE/INDEX additions; backfills, destructive changes, triggers and column alterations require a separately reviewed migration plan. `scripts/review-calibration-staging.sql` is not a regular migration and is never executed here. The production validator rejects its presence.

Run locally without credentials: `python scripts/d1_migrate.py preview` and `python -m unittest discover -s scripts -p test_d1_migrate.py`. Remote writes require explicit `--apply` and an authorized Cloudflare token, and should normally run only through the serialized workflow.

## Alternative: private Levelrail preview migration runner

Use the versioned `.pipelines/resume-preview-migration.yaml` as the definition
of an **app-less scoped project pipeline** on an existing Levelrail node.
This is a migration runner only; no service, app, auto-hostname, domain, published
port, app database, persistent container, deployment, cron, review or AI call
is required. A job starts an isolated temporary container. The original GitHub
rollout above must remain disabled while using this path; never permit simultaneous
writers. Do not use or expose Levelrail's DNS credential for D1.

### Owner setup (no automatic execution)

- Create a dedicated empty private project, `resume-ai-preview-migrations`.
  Restrict pipeline editing, execution and secret-management access to the owner
  or separately approved trusted operators. Do not attach any app or database.
  Project pipeline authors can reference project secrets; do not share this
  project with unrelated workloads. Existing GitHub integration stays unchanged.
  Levelrail v2.0's app creation requires a port, and scaling requires at least one
  replica. An app-less project avoids creating an app or accidental public route.
- Add the following encrypted **project** secrets through the owner's approved
  secret UI only after explicit authorization: `RESUME_PREVIEW_D1_TOKEN`
  (least-privilege D1 Edit credential for the Resume AI Cloudflare account,
  **no Workers/Zone/DNS permissions**) and `RESUME_PREVIEW_CF_ACCOUNT_ID`
  (account identifier). Cloudflare account-scoped D1 Edit may permit all
  databases in that account; do not describe it as database-scoped. The runner
  independently fixes the approved account and preview DB name and UUID.
  No GitHub API token or GitHub deploy key is required for the public clone.
- Use Levelrail CLI v2.0.0 to validate the exact tracked file:
  `levelrail-cli pipelines validate .pipelines/resume-preview-migration.yaml`.
  The previously downloaded official CLI was verified against its published
  SHA-256; the local syntax validator passes. Then, only after merge and owner
  approval, save the exact file to the dedicated project with
  `levelrail-cli pipelines scoped save --project <project-id> .pipelines/resume-preview-migration.yaml`.
  Check the saved definition against the reviewed file. App-less project
  definitions do **not** automatically sync from the repository; re-save them
  only from reviewed main when they change. Do not attach app sync or deploy hooks.
- Verify the only trigger is manual, the exact `commit_sha` parameter is
  required, concurrency is fixed and serial, there are no retries, and the root
  approval job gates the final job. Restrict root approval to the owner.
  Runtime operation against the user's control plane and project secret UI
  remains unverified. Confirm the isolated job images support the SHA-256
  Git object format and access GitHub and public npm, without adding GitHub CI
  or Cloudflare credentials to the secretless steps.

### Run and recover

1. Start the owner-managed scoped pipeline manually with a 64-character
   lowercase SHA-256 commit input for exact current main, only after that push's
   **Verify resume-ai** is green. The first secretless job validates the parameter
   before using it, initializes a SHA-256 repository, fetches the public main
   branch with no stored GitHub key, and refuses any mismatch. It checks exact
   checkout/main and all three CI jobs, reruns local migration and orchestration
   tests, and validates contiguous migration files and the hard-coded preview DB.
   Stop if checkout, SHA-256, GitHub API or CI evidence is unavailable.
2. Inspect the exact SHA and CI run in the preflight log. Approve only that
   preview operation at the separate root approval job. The final job must see
   successful approval. It re-clones the same main into its fresh workspace,
   verifies the exact input SHA, installs locked Wrangler dependencies without
   credentials, and repeats preflight. Only its last step receives the two
   isolated project secrets and repeats exact-current-main verification just
   before invoking the existing `scripts/d1_migrate.py preview --apply`. It
   never calls Wrangler deploy. The job must return canonical schema and full
   ordered migration ledger verification.
3. A repeated explicitly approved run against the same current main is safe:
   native Wrangler's ledger skips applied migrations, and all expected DDL and
   ledger entries are checked. If main moves, restart at its new green SHA.
   Levelrail may resume an interrupted step after control-plane restart; the
   migration is idempotent, but a failed/drifted run requires operator inspection.
   Do not automatically retry, roll back or enable independent writers.
4. Separately validate the deployed staging Knowledge Graph with synthetic data
   only (UI, search, fact/edge creation, extract/derive, and editor grounding).
   This pipeline does not create an authenticated staging account or execute
   UI/MCP smoke or deploy anything. Production requires separate owner
   authorization and a new reviewed release pipeline; none is supplied here.

See [Levelrail Pipelines at v2.0.0](https://github.com/glincker/levelrail/blob/v2.0.0/docs/pipelines.md)
and [Levelrail Jobs](https://docs.levelrail.com/jobs) for scoped pipelines,
manual parameters, step-level secrets, approvals, concurrency and ephemeral jobs.
