# Dark IKR-83 guest and MCP follow-up

This extends the account-only draft service with a guest trial and narrow
MCP scope. Nothing is enabled. All real calls, guest issuance and MCP tool
discovery remain gated off by the reviewed immutable hosted policy, not by
a browser variable or key presence.

## Bounded global free-provider allowance

Migration 0004 adds a finite provider allowance row, shared across account
web, MCP and guest execution. Every dispatch reserves one call and the
entire documented normal 64k input-token context before sending data, in
an atomic D1 batch. No long-context or image Danger-Zone flag, retry or paid
fallback. No speculative refund, even if request fails or is cancelled:
the provider could have processed it. This is intentionally conservative.
No daily reset: the global finite allowance is separate from daily user
credits. An existing allowance ID cannot be enlarged by changing the
configuration. A future rollover requires reviewed new allowance ID and
independent evidence of remaining genuinely free balance. The policy
defaults to zero permitted calls, zero free input tokens, no allowance ID,
empty model allowlist and `providerFreeOnlyVerified:false`; no flag or
key alone can permit a dispatch. Do not set positive values without
owner-approved proof of provider-enforced prepaid-only free allowance and
no paid overage/postpaid charge/automatic recharge. An application cap
does not itself prove nonbillable provider access. Actual provider token
counts, conservative list-price estimate and unknown billed amount remain
separate.

## Guest trial API (same origin, no account)

All guest routes are POST at `/api/reviews/guest/{session,quote,start,usage,status,cancel}`.
Existing signed-in account requests use the account endpoints, not guest.
Guest session requires explicit `{consent:true}` and a trusted Cloudflare
network address (never a JSON-supplied IP). It creates an opaque randomly
generated 256-bit credential as `__Host-resume-review-trial`, Secure,
HttpOnly, SameSite Strict, Path=/, 30-day lifetime. No raw token in response
JSON or database; only its digest. If existing valid cookie, no second trial
is created. Session returns `{expiresAt,balance,trialLimit:1,resetAt:null}`.
Limit one new trial per IPv4 address / IPv6 /64 per UTC day, using a rotated
random daily salt and digest stored separately from result. A cleared cookie
does not immediately mint a new trial. No raw IP, browser fingerprint, resume
or JD text in rate-limit analytics. This cannot prove one unique human:
NAT clients can share a cap, rotating network/browser may evade it later.
Global finite provider cap and additional abuse monitoring remain mandatory.
Allow explicit sign-in to obtain account allowance; no silent migration of
guest data to an account.

Guest quote/start use the account contract except
`{snapshot:{children:[...]},consent:true,idempotencyKey,job?}` replaces target.
The exact approved tree schema, visible projection, redaction and evidence
checks are reused. No draft or revision is created. The snapshot hash binds
quote/start; changing the snapshot requires a new quote. Guest status/cancel
requires its cookie and job ID scoped to it; account IDs and other cookies
cannot inspect the guest result. Quota is one total successful credit per
issued capability, not a daily refresh. Usage/resetAt null. Result has same
scores/provenance and separate unverified artifact state. A consumed guest
result is no longer accessible after 24 hours; status explicitly reports
`resultUnavailable:true`. No automatic import or account save.

Rate data and salts expire each UTC day; guest session expires after 30
days; private result retention is 24 hours. Bounded opportunistic reaper
deletes expired records; a later scheduled cleanup is still required to
guarantee physical deletion without incoming traffic. Expired private result
is never readable even if cleanup is delayed. Opaque accounting tombstones
are retained to preserve debit/replay evidence; actual retention policy for
aggregate and audit rows requires explicit owner approval before launch.

## MCP

Scope `review` must be separately granted alongside `read`. Existing
read/write/publish/selection grants are never enough and are not altered.
New scope, tools, provider access are not advertised while the hard policy
is off. Before any activation, approved consent UI must explicitly explain
third-party evidence transmission, shared hosted credit usage, and separate
review scope. The MCP service invokes the exact same account quote/start,
status/cancel/usage handler with UID from verified OAuth grant and explicit
`consent:true` input. No independent credit budget or provider path.
`review_quote`, `review_start`, `review_status`, `review_cancel`,
`review_usage` use the same input and response shape as account HTTP
endpoints. Long request behavior is the same bounded synchronous start and
idempotent recoverable status; no duplicate dispatch if client reconnects.
A separate scoped local BYOK import remains outstanding.

## Validation and remaining gates

`node --test server/review-guest-mcp.test.mjs server/review-hosted.test.mjs`:
synthetic fixtures only, mocked Jev, SQLite and actual local Miniflare D1
with migrations 0002–0004; guest one-time issuance/debit, network collisions,
expiry, privacy, cross-owner access, same web/MCP debit, narrow scope and
global dispatch capacity contention. No actual grants, credentials,
deployments, remote migrations or provider requests.

This remains an incremental dark backend slice. No UI consent or explicit
guest save/import, autonomous job/reap scheduler, review history/compare,
approved findings/tags, human calibration, live synthetic benchmark, or
production rollout. Need post-merge fresh branch and exact CI before
shipping. Do not activate until those gates and provider proof are satisfied.

### Account-only history and delete

POST `/api/reviews/history` optionally accepts
`{target:{id,revision?},limit:1..50,before:{createdAt,jobId}}`.
It returns private verified result summaries with exact revision and lens
hash, rubric/parser/prompt/model, two scores and cursor; no evidence raw
text or ledger secrets in list responses. `review_history` exposes those
same summaries only to the narrow OAuth review+read scope. Detailed result
is still available via status by job ID. Compare only identical rubric,
parser, prompt, model and lens, not unlike scores. Account editor may use
`/api/reviews/delete` with `{jobId,confirm:true}`; private result is removed,
credit debit and idempotency tombstone remain (deletion does not refund).
No MCP delete tool and no guest account history. UI should explicitly
confirm user intention before sending third-party data or deleting; the
server cannot establish a physical click for an external MCP client,
so require narrow OAuth consent plus per-request explicit consent field
and client-side confirmation guidance.
