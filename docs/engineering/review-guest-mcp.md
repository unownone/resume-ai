# Authenticated review, MCP and historical records

IKR-92 supersedes the earlier guest-review design. All new reviews require an
authenticated account. Guests select **Sign in to review** to begin Google
sign-in directly in the existing tab. The exact in-memory draft is retained,
including unsaved content; no new review, cookie or save occurs. Once signed in,
the owner may explicitly select **Save draft to review** to create a private
account draft. The subsequent Review action is separate and never publishes.

Legacy `/api/reviews/guest/*` routes reject before cookie issuance, quote,
reservation, provider dispatch or debit. There is no new guest review,
registration or guest credit workflow. Existing private records and their
accounting tombstones are retained (not migrated, reset or scored). The
historical code and migration tests document compatibility and retention, not a
supported way to evaluate a resume.

## Bounded provider allowance

Account web and MCP share one finite provider allowance. Each dispatch reserves
one call and the documented full 64k input-token context in an atomic D1 batch
before sending evidence. No long-context or image expansion, automatic retry,
paid fallback or speculative refund. The global cap is independent of the five
daily user credits. Its ID cannot be expanded by editing configuration; any
new allowance requires new approval and operator verification of prepaid
access, without postpaid charges or auto-recharge.

The initial immutable production allowance caps reservations at 1,000 calls
and 64 million input tokens, $2.688 at standard list rate, and ends before
Jan 17, 2027 UTC. Production identity, an unexpired authorization, runtime
flag and key are mandatory. It is not a provider billing guarantee. Actual
reported input/output tokens, estimated standard list price and unknown
billed amount remain separate.

## MCP authorization and review

The optional `review` scope must be separately granted alongside `read`.
Existing read/write/publish/selection grants neither authorize review nor
change. Hosted tools are absent from discovery while the runtime/production policy is off.
Even when tools are available, the agent must obtain explicit confirmation of
the exact private resume revision, optional confirmed JD, Jev destination and
actual quoted cost. The same authenticated account service and daily ledger
are used in web and MCP; no independent provider or credit budget exists.

`review_quote`, `review_start`, `review_status`, `review_cancel`,
`review_usage` and `review_history` use the account contract. Omit the job
member for document quality alone; supplying exact selected job criteria
requests both quality and job match for one verified successful credit.
Unconfirmed starts recover status using the same request identity and never
automatically dispatch again. No local review, keyword scoring, BYOK import,
or simulated score is offered as a fallback.

## Private account history

POST `/api/reviews/history` optionally accepts
`{target:{id,revision?},limit:1..50,before:{createdAt,jobId}}`.
It returns private verified summaries with exact revision/lens hashes,
rubric/parser/prompt/model and scores. Compare only compatible contexts.
Detailed private results remain available through status with the same owner
constraint. Editor-only deletion requires explicit `{jobId,confirm:true}`;
debit and idempotency tombstones remain. There is no MCP deletion tool.

## Validation and release

Synthetic tests cover account/MCP scope isolation, shared quota, optional JD,
one-shot reserve/commit/release, historical storage compatibility, and
fail-closed legacy routes. Initial activation follows the V7 synthetic
benchmark, independent human validation and explicit owner authorization.
Verify live capability and account behavior separately; do not infer
provider billing or spend safety from application credit counts.
