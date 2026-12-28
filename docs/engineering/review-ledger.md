# Hosted review credit ledger

This is the server-side accounting primitive for hosted resume reviews. Browser and MCP callers must share this service and supply no owner, balance, grant, or result-trust assertion. The integration layer derives `principalId` and `principalKind` from validated Firebase auth or a server-issued consented guest session, and computes opaque request, canonical, and result digests. Do not put resume/JD text, prompts, API keys, or contact details into these identifiers or ledger events.

## State and invariants

`review_credit_grants` are immutable grants. Account grants are five credits keyed by UTC date and expire at the following UTC midnight. A guest trial grant is one credit keyed by a server-issued trial key and unique globally, so changing guest session IDs cannot mint another trial. Future grant sources are schema seams only. Grant corrections must be new compensating records.

Each job has one idempotency key scoped by principal and principal kind, one opaque request digest, and one canonical review key. The partial unique index allows at most one reserved job for the same principal, kind, and canonical key. Reservations allocate one credit from the earliest-expiring eligible grant. A grant's remaining amount is the grant amount minus reserved and committed allocations; a released allocation is restored. An in-flight allocation stays tied to its original grant across UTC reset.

```text
absent -- reserve (one allocation + event) --> reserved
reserved -- verified result + matching unexpired lease --> committed
reserved -- failure/cancel/reaper --> released
committed and released are terminal
```

The `commitReview` D1 batch transitions the job, commits its allocation, writes the full verified result JSON, and records a commit event together. It rejects expired or mismatched leases, incomplete/non-hosted results, and a digest that does not match the exact persisted JSON. A duplicate commit with the same result digest is a free replay; conflicting output is rejected. A released or committed job cannot be charged again. Late workers cannot settle after release. The lease is intentionally internal and must never be returned to the browser or MCP client.

## Integration contract

Use `quoteReview`, `reserveReview`, `commitReview`, `releaseReview`, `reapExpiredReservations`, and `getReviewBalance` from `server/review-ledger.ts`. The database must support D1 `batch` semantics (transactional all-or-nothing statements); `server/local-db.ts` supplies the SQLite equivalent with `BEGIN IMMEDIATE`. Do not call the provider until `reserveReview` returns `status: "reserved"` with its internal lease token. Replays and canonical duplicates return cost zero and never expose the lease. On provider or verification failure, release by the same job and lease. Only persist successful complete results through `commitReview`.

The API accepts the trusted server principal as an argument because auth middleware is outside this module. Integration must not forward any caller-controlled owner field. `requestDigest` identifies the exact submitted request, while `canonicalKey` identifies a review that can safely coalesce or replay for the same principal and principal kind. Both must include the frozen resume revision, optional job description, rubric/evaluator versions, model, and mode as applicable, but contain no source text. Recompute and compare the quote at start; never trust a client balance or quote.

## Operations and recovery

Run migration `0002_review_ledger.sql` separately against preview and production D1 after verifying each binding and backup. The migration creates accounting and private result tables only. Do not deploy or enable hosted review based on migration success alone; provider non-billable allowance, independent human review, authentication, budget controls, staging behavior, and release sign-off are separate gates.

Run `reapExpiredReservations` before new hosted work and periodically from a bounded durable task. It releases expired leases with an idempotent terminal transition, returns credits, and records a release event. A provider call may have incurred provider spend even when the user credit is released; operator spend accounting therefore stays separate from this user ledger. A late provider response after reaping is discarded. Never revive a released job or retry it with its old lease.

Queries and event rows are principal-scoped. `review_results` contains private output and must be read through the same ownership check. `review_credit_events` intentionally has no content-bearing columns. Deletion/export policy for result JSON is separate from the minimum credit audit trail. Do not log SQL bind values, request bodies, provider responses, or result JSON.

## Local checks

```sh
node --test server/review-ledger.test.mjs server/review-concurrency.test.mjs
npm run typecheck
node scripts/review-d1.mjs
```

The SQLite tests exercise multiple connections to a temporary file and use synthetic opaque identifiers/results only. These checks establish local transaction behavior, not Cloudflare staging/production behavior, provider spend, human score validity, or permission to enable hosted reviews.

## Dark release constraints

Apply the additive files in order, first `migrations/0002_review_ledger.sql`, then `migrations/0003_review_usage.sql`. The local adapter loads the same files. No migration runs on the Worker automatically. Keep the hosted policy disabled and its maximum calls at zero. The operator metrics module records only enumerated states, opaque model/rate digests, durations and nullable counts or USD micro-units. Missing usage stays unknown. Report failed spend separately from entitlement settlement.

Set `needsMatch` from the confirmed lens, include it in the canonical and request digests, and submit the complete engine output with trusted verification and hosted-mode markers. Never trust a client assertion of those markers. The ledger verifies the result envelope and digest. The upstream verifier owns evidence and provider authenticity. A purge via `deleteReviewResult` removes private output, leaves the job tombstone and allows a fresh quote with a new key. Use a pseudonymous principal. Guest trial IDs need consent, server issuance and external throttling before guest activation. A new unrelated identity cannot be recognized by this primitive alone. Durable scheduling, guest issuance, retention policy, operator access and live staging remain separate gates.
