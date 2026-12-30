> Hosted-only editor (IKR-92): one explicit Review action authorizes the existing exact quote followed by a first start if the quote is valid and within the disclosed one-credit maximum. There is no separate consent checkbox, local matcher or BYOK import entry. A blank JD omits the job member and renders quality alone; a nonblank JD uses confirmed exact criteria for both scores. Guests sign in directly; the in-memory draft remains local until they explicitly save it privately to review. No guest review session, cookie or quote is available. The API/MCP quote/start contract, explicit consent, optional OAuth review scope, free allowance and production runtime gate remain unchanged. Unconfirmed starts can only recover status using the same request identity, never automatically dispatch again.

# Hosted Jev review (IKR-83/84)

See [authenticated MCP, provider allowance and legacy records](./review-guest-mcp.md) for narrow OAuth scope, private history and shared finite provider capacity.

This implements an authenticated account path through the real TypeSafe
System One HTTP contract and the existing IKR-81 evidence engine and IKR-82
transactional ledger. Production activation is explicitly authorized on a finite prepaid allowance following V7 synthetic calibration and owner review. The production runtime flag remains the operator kill switch.

## Provider and spend gates

The original Jevsume [HTTP provider](https://github.com/unownone/jevsume/blob/main/packages/jev/http.ts)
and [official System One reference](https://docs.typesafe.ai/api/system-one)
both specify `POST https://api.typesafe.ai/v1/systemone`, Bearer authentication,
JSON `{model,state,questions}` and response `{model,answers,usage}`.
Use the server-only Cloudflare secret `TYPESAFE_API_KEY` on resume-v2 (not
jobOS, not a VITE variable). No base URL, alias, key or model is set by a user
request. Pin candidate `jev-1.16.0`, documented as long-term supported in the
[model list](https://docs.typesafe.ai/models). Quality-only uses one bounded call. Small matched reviews ordinarily use two (quality and atomic joint match); mandatory criteria reserve a third call before quote, only dispatched to independently verify a provisional negative if present. Larger exhaustive partitioned reviews use the existing global adjudication to verify negative candidates, still at most eight calls and one user credit. The prequote planner calculates worst reachable call count, choice cardinality and UTF-8 bytes, and rejects unsupported size before dispatch or debit. Each dispatch independently reserves 64,000 input tokens, so a worst supported review requires 512,000 tokens/eight calls. Lease is at least 120 seconds or planned calls ×15 seconds +60 seconds overhead (maximum 180 seconds), checked before every dispatch and after allowance reservation. Actual response bytes capped at 500,000. No automatic retries or fallback. Refuse ambiguous, incomplete, invalid,
wrong-model and cross-revision evidence. No raw provider responses or secrets
in logs and no render/publish/export action.

The model is **pay-as-you-go** ([pricing](https://typesafe.ai/pricing)). The
standard public list rate is $0.042 per million input tokens; the model's
current introductory rate is half through 2026-12-31 UTC. The ledger records
actual input/output token counts reported by the provider when available,
a clearly labeled undiscounted list-rate estimate (rounded up in USD
microunits) and hashed rate provenance. It does **not** infer the billed
amount (null until independently reconciled). Unknown cost is not zero.
The model docs and public API index provide no verified free-only cap
or balance-check endpoint. A configured key does not prove spend safety.
The operator verified a prepaid promotional balance, absence of payment card
and auto top-up, and a provider monthly ceiling before initial activation.
This is not an API-level assurance of actual billed amounts or remaining
promo credit. No real resume was sent for calibration. Review entitlement
(5/day) is not a provider spend guard.

`hostedReviewPolicy` permits production only with the existing encrypted key,
`HOSTED_REVIEW_ENABLED=true`, and the finite initial allowance: 1,000 calls,
64 million reserved input tokens, $2.688 maximum at the current standard
list rate. The allowance stops at 00:00 UTC on Jan 17, 2027 and never
automatically renews. Before that time or capacity is reached, reconcile actual
provider usage/billing; any new allowance needs fresh owner authorization.
Do not extend or reset the existing ID. Preview identity, missing key, false
or missing flag, or expired allowance deny review. No paid fallback. Set
`HOSTED_REVIEW_ENABLED=false` in the live Worker to disable new calls and
remove MCP review discovery immediately; persist the false value in
`wrangler.jsonc` for subsequent deployments (the repository value is the
source of truth). Preview explicitly sets false. Existing grants retain their explicitly consented scopes but
cannot invoke review while off. Do not change staging or production secrets
based on this document.

## Authenticated web HTTP contract

Same-origin POST JSON, Firebase bearer authorization as existing editor
routes. Authentication derives owner from signed account UID, never from a
body field. All responses private, no-store. Route rejects missing/wrong
Origin. While disabled, valid authenticated requests return 503
`{enabled:false,error:"HOSTED_REVIEW_DISABLED"}` with no ledger or provider
side effects. Legacy guest routes reject before any session, quote or dispatch. MCP review tools remain absent while disabled. Never substitute fixtures in live requests. The public GET /api/reviews/capability is a data-free Boolean availability signal, not authorization or a quote; it cannot initialize schema, query DB, issue cookies or call a provider. The editor disables Review unless availability is true.

- `/api/reviews/usage` body `{}`: `{balance:{available,reserved,committed},
  resetAt,dailyLimit:5}`. Daily free grant is idempotent, resetAt is UTC ms.
- `/api/reviews/quote` body `{target:{id,revision},consent:true,
  idempotencyKey,job?}`; job is a confirmed lens:
  `{confirmed:true,text,criteria:[{id,start,end,dimension,
  categoricalCredential?}]}`. Criteria are exact selected UTF-16 JD spans,
  never hidden AI-generated terms; valid dimensions correspond to the
  existing review engine. Response `{quoteDigest,expiresAt,cost,available,
  status,jobId?,jobStatus?,resetAt,provider,model,rubric}`. Cost 0/replay or
  1/new; quotes make no model call. Quote is valid until the stated
  epoch-millisecond boundary (max 5 minutes). No price increase without new
  quote. The digest is a consistency check, not an auth token.
- `/api/reviews/start`: original quote request plus `quoteDigest` and
  `expiresAt`; exact revision and lens revalidated. The start handler
  reserves in D1 and evaluates synchronously in the bounded request;
  if a duplicate request coalesces, it returns durable pending state.
  Complete state atomically stores the verified result and debits one credit.
  Timeout/failure/cancellation releases reservation. Status and result from
  the durable row are authoritative. No automatic second bill.
- `/api/reviews/status` and `/api/reviews/cancel`: body `{jobId}`.
  Start/status/cancel return `{jobId,status,balance,resetAt,result?,
  releaseReason?}`. Status is reserved/committed/released; result exists
  only for a successful, evidence-verified hosted run, with model and
  rubric provenance, revision/lens digests, two independent score summaries
  if job mode, and separate artifact unverified state. No simulated phase
  percentages, unsupported hiring/ATS conclusions or fake error scores.
  Result includes providerUsage token counts and list-rate estimate;
  actual billed cost remains null.

429 insufficient credits, 409 stale quote or idempotency conflict, 404
unknown/foreign revision or review, 400 invalid JSON/shape, 403 invalid
Origin, 503 unavailable. No provider exception text or lease tokens are
returned. Retry same request key and re-quote at reconnect for status;
a released prior key does not restart provider execution. A new intentional
review uses a new key and quote.

## Recovery and limitations

D1 reserved jobs and leases persist independently of the request; on
status/quote/start/usage/cancel the bounded existing reaper atomically
releases stale leases. A lost request does not cause a fresh automatic
bill; a late worker cannot commit after release. Cancellation is
authoritative for settlement; an in-flight provider may have received
the request before cancellation. Do not promise remote provider cancellation.
Finite provider capacity, private account history and narrow OAuth MCP tools are implemented; they are gated by production identity, the runtime switch and allowance expiration. Legacy guest or local review is not an available workflow. Operator reconciliation and live account smoke remain operational verification tasks. No new paid resource is provisioned by this contract.

Tests use a fabricated account and resume, no real resume or key.
`node --test server/review-*.test.mjs`
exercises the synthetic route, actual implementation of transport with
mock fetch, ordinary Worker dark gate, real local Miniflare D1 migration,
duplicate starts, release/recovery, evidence validation, redaction, result
and owner isolation. Existing strict transfer and browser tests remain
unchanged and must pass separately.
