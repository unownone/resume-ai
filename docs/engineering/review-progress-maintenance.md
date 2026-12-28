# Truthful hosted review progress and maintenance

Local preparation; no deployment, remote migration or cron registration.

## Truthful phases and maintenance

Migration 0005 adds only job phase and timestamp; no prompt, text, key or
lease information. While status is reserved, status endpoint may return
`phase` and `phaseUpdatedAt`. Phase values: scanning (validate frozen
source), evaluating_quality, evaluating_match (only if actually required),
verifying (final completeness), committing (atomic settlement). No fake
percentages or timer-driven progress. CAS is owner/lease/expiry scoped,
monotonic, terminal state always authoritative. A missing phase is
possible if interrupted directly after reservation. A duplicate start or
quote retrieves stable job ID. No retry or second charge on reconnect.

The Worker code adds a `scheduled()` maintenance handler with a disabled
runtime flag `REVIEW_MAINTENANCE_ENABLED`. No cron is registered; future
configuration requires explicit approval and verified free Worker/D1
headroom. [Cloudflare official cron docs](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
and [limits](https://developers.cloudflare.com/workers/platform/limits/)
document UTC cron and five free-plan triggers/account. A five-minute
schedule would be 288 invocations/day plus bounded D1 operations; check
owner account plan and current usage. Handler only reaps expired
reservations, expired guest capabilities/network salt/private results,
and terminal opaque progress rows in bounded batches. No provider calls.
If migrations absent, it no-ops safely. Physical TTL cleanup remains
best effort under backlog; read access to expired guest result is
already denied independently. Retention for opaque accounting tombstones
still needs approval. No actual schedule, spending setting or paid
resource created.

Test with `node --test server/review-calibration.test.mjs server/review-progress.test.mjs`
and existing review suites, local mocked provider and actual local D1
one-shot concurrency. No live model evaluation yet.
