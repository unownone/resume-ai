> **Local proposal only (v4): not authorized for deployment or execution.** The independent quality-only fictional case runs first, then the four unchanged matched cases. Nine calls maximum, 576,000 reserved input tokens, standard list ceiling $0.024192; intro price $0.012096 through 2026-12-31 UTC. Output is free under the [provider pricing contract](https://help.typesafe.ai/articles/5187202169-how-much-does-jev-cost), actual charges are not inferred. v1/v2/v3 are read-only; the previous v3 run failed and is not replayable. No new row, configuration, secret, spend, or rollout is authorized by this document. Historical v3 workflow notes below remain archival.

# Staging-only synthetic Jev calibration

**This candidate is code preparation only. It does not provision any remote schema, config, secret, deployment, cron or real TypeSafe call.** Normal hosted
web/MCP/guest policy stays hard-disabled. A live synthetic test can be
approved separately from product activation.

## Free-only approval boundary

Owner-authenticated TypeSafe console evidence observed by the project
owner's assistant: $4.98 of $5 monthly promotional credit remaining,
expires Jan 17 2027 UTC; no payment method, auto-recharge off. Official
[pricing/help](https://help.typesafe.ai/articles/5187202169-how-much-does-jev-cost)
and [credit terms](https://typesafe.ai/legal/credit-terms) require positive
prepaid balance and document HTTP 402 once credit is depleted.
Account/workspace spend limits are separate and may have delayed
enforcement; this harness therefore uses its own immutable bounded
allowance, not a user's daily resume credit. Reverify current balance and
no payment method/auto-top-up immediately before any owner-approved live
test; don't alter organization-wide billing settings from this workflow.

Only dispatch candidate `resume-ai-jev-calibration-2026-12-29-v3`; v1 and v2 are permanently read-only. Four synthetic
paired/direct/mention-only/nonmatching/transferable combined reviews, no
user-supplied input. Pinned Jev 1.16.0, existing exact review engine/anchors,
editor-only artifact checks, no raw provider output. At most eight
dispatches, reserve the full normal 64k possible input tokens per dispatch
in the existing D1 global allowance table, total 512,000 max. Conservative
undiscounted $0.042/M list price = $0.021504 upper bound. Separately obtain fresh owner approval for at most 8 calls and 512,000 reserved input tokens before provisioning v3. No refund of reserved provider capacity, no
retry, alias, fallback, automatic paid call or second run with this ID.
Any 402, 429, timeout, malformed/incomplete review stops the entire run;
an unmetered call is not assumed zero. Report actual observed token counts
with unknown calls separately, list-rate estimate, billed cost null.
Directional sanity checks are author-labeled synthetic tests, **not**
independent human calibration or proof of model quality.

## Operator-only staged path (review before enabling)

1. Require reviewed merge of #108 (ledger migrations 0002–0004) and
   review of this branch. Verify the target is the isolated Cloudflare
   **preview/staging** Worker and D1 binding, not resume-v2 production
   data. Staging project `jobos-staging`; expected D1 preview database
   ID is `6defa5f4-1ab4-43ff-94e6-467c2c951cf6`. The code cannot
   introspect D1 database ID directly; check actual deployment/binding
   configuration independently. The matching sentinel row below is a
   second fence, not a replacement for binding inspection.
2. Verify the existing `TYPESAFE_API_KEY` encrypted server binding in
   the staging runtime; do not retrieve/copy production credentials, put
   them in VITE variables, shell logs or chat, or provision new secrets.
   If absent, stop. Only boolean presence is returned by preflight.
3. After explicit operator approval, apply `scripts/review-calibration-staging.sql`
   **only to the verified preview D1**, never production or regular
   migrations. Insert a single `review_calibration_runs` row, ID and
   binding ID as above, `operator_digest=SHA256("calibration-operator:"+uid)`
   for the verified staging test account, `state='ready'`, `expires_at`
   within 15 minutes and `updated_at` epoch milliseconds. Do not expose
   the raw UID, credentials or auth token in evidence. Never reset this ID.
4. Preview-only nonsecret variables `REVIEW_CALIBRATION_RUN_ID` =
   fixed ID and `REVIEW_CALIBRATION_BINDING_ID` = preview D1 binding ID.
   No such values in committed deployment config and no production change.
   A new preview deployment/config requires explicit approval. Actual
   route in standard production with normal Firebase project returns 404;
   dev-token bypass also disabled. Only existing signed-in Firebase Google
   auth and matching operator digest may reach the route. Same origin POST,
   bodyless fixed routes, no caller-controlled resume, model, endpoint or key.
5. Choose **Check approval** in the authenticated staging session. It sends
   a bodyless POST to `/api/__review-calibration/diagnostic`. The same response supplies read-only approval metadata. The server
   derives the fixed run ID and never parses a caller action. Verify keyPresent and appAllowanceReady are true, run ready,
   correct model, deadline, eight calls/512k maximum, $0.021504 standard
   upper estimate. This is read-only and does not contact TypeSafe.
6. Only after separate root/operator approval to use the promotional
   allowance, invoke once using the same authenticated staging session:
   First click **Check run transport (no dispatch)**; it sends the exact
   run route an exclusive `X-Calibration-Confirmation: CHECK_TRANSPORT_ONLY`
   literal that cannot claim, reserve or dispatch, regardless of run state.
   Only `200 TRANSPORT_OK` proves the route was reached; it grants no approval.
   **Run once** is enabled only after this check and explicit consent. It sends a bodyless POST to `/api/__review-calibration/run`
   with exact header `X-Calibration-Confirmation: RUN_SYNTHETIC_PROMO_ONLY`.
   This confirmation is not an authorization credential. The same operator,
   binding, origin and atomic approval fences remain mandatory. The legacy
   JSON route shares the one-shot claim and cannot dispatch a second run.
   Atomic D1 claim and first full-context reservation in the same batch fence concurrent invocation and prior/mismatched allowance. If client disconnects,
   query preflight for report; never reset state or retry a running/failed
   ID. No public product activation, ordinary reviewer scope or credits.
7. Review sanitized report and existing provider console billing delta;
   no claim of actual billed cost without verification. Revoke staging
   operator config after evidence capture and leave product gate disabled.
   Do not modify actual spending/billing settings or production. Owner
   approval is still required before any future staged or public release.

No shell access to the deployed provider secret is needed. A local
synthetic mock run cannot prove that the actual staging binding exists.
The current Dot cloud shell key presence check was false; no credentials
were printed or copied.


Offline test: `node --test server/review-calibration.test.mjs`, local mocked provider and actual local D1 one-shot concurrency. No live model evaluation yet.

## IKR-87 operator caller

Use the exact configured HTTPS branch host under `resumes-preview.ikr.one`
and open `/__review-calibration` directly. There is no workspace or MCP
entry. Cloudflare Access must admit the operator first. A Forbidden page
there requires normal approved preview access before Firebase can run.
Use the existing staging Google account whose UID was used for the digest.
Never copy tokens into a console or use a development identity.

After verifying the isolated binding and provisioning the row above, click
**Check approval**. Only a matching, unused allowance and ready response
with at most 15 minutes remaining unlock the confirmation. Recheck promo
balance and billing controls independently. Only with approval, tick the
confirmation and click **Run once**. Never repeat on a timeout, error or
unknown result. Inspect the original preview D1 row and allowance instead.
The displayed list estimate is not a billing receipt or human calibration.

Offline checks: run `CHROME=/path/to/chromium node scripts/calibration-browser.mjs`
for the unmodified signed-out entry and an in-memory build with synthetic
Firebase auth and intercepted responses. No service credentials are used.
The bundled Worker startup check exercises the shell and API fences.

### Read-only incident check

On the configured preview operator page, choose **Check route only**.
This is a bodyless same-origin POST to
`/api/__review-calibration/diagnostic`. It requires staging Firebase
authentication and a matching operator digest, fixed run ID and binding
in the existing preview row. An expired or consumed row is sufficient
for this check. Do not reset, renew or replace it.

`DIAGNOSTIC_OK` confirms the authenticated route, D1 read and local
Request construction with synthetic authorization. The diagnostic
skips schema initialization and never fetches the provider, reads its
key, reserves allowance or enables a run. Firebase verification can still
require public signing keys. A successful check cannot establish past
request status, provider connectivity, billing eligibility or approval.
Record only the status code and time. Stop on any unexpected result.

Compare the two read-only results on the same page. **Check route only**
and **Check approval** send identical empty POSTs to the same read-only diagnostic path.
Both use the same origin, Firebase session and no redirects
or automatic retries. The Firebase configuration request alone uses GET.

- `200 DIAGNOSTIC_OK` with `200 EXPIRED` is expected for an otherwise
  ready, expired record. The browser checks expiry against its clock.
- `404 OPERATOR_UNAVAILABLE` means authenticated operator lookup did not
  match. All mismatches are deliberately indistinguishable.
- A plain HTTP 404 or `404 NOT_FOUND` does not prove operator lookup ran.
  Check the active preview build and configuration without changing them.
- `NO_HTTP_RESPONSE` means the browser fetch rejected, including a blocked
  redirect or connection loss. It does not identify which occurred. Never
  follow an unexpected redirect or retry a run.
- `401 AUTH_REQUIRED` means the Worker could not authenticate the session.

These checks never authorize another run. Do not reset a prior approval.

## Versioned one-shot approval and normal Access refresh

The original `resume-ai-jev-calibration-2026-12-28-v1` and `resume-ai-jev-calibration-2026-12-29-v2` are read-only forever, even if either record is accidentally marked ready. The only dispatch candidate is `resume-ai-jev-calibration-2026-12-29-v3`, requiring a separately authorized new operator row, exact preview configuration, and independent finite allowance. Do not modify or reset the old rows or their allowances. Unrecognized identifiers fail closed.

Use **Check run transport (no dispatch)** after normal authenticated navigation; it returns fixed approval metadata as well as TRANSPORT_OK. An eligible v3 proof is stored for at most 15 minutes in tab-scoped session storage, bound to the current Firebase UID and hashed browser module URL. This contains only nonsecret fixed response metadata, no token, provider key or confirmation. On normal reload it restores the diagnostic proof, not consent: the operator must re-confirm the promo settings. Account/build mismatch, expired/invalid proof, or a failed check clears it. Actual run consumes the proof before issuing the request, includes the fixed run ID and exact expiry, and never retries. Server still checks all authorization, expiry and atomic allowance/claim fences; client proof cannot authorize dispatch. A lost response requires staging record inspection, not retry.

### Bounded validation diagnostics (offline reproduction)

A metered successful System One envelope is not sufficient to verify a review.
The transport already validates model, usage and the answer container; the
adapter then verifies each choice, and the deterministic engine checks exact
evidence spans and completeness. A malformed or unsupported answer is still
terminal, not a reason to retry, infer evidence, or fabricate a zero rating.

An operator-only failed synthetic case may include a diagnostic object with
one static stage, one finite reason code, and when applicable an integer item
index in the fixed synthetic case. This categorizes missing/extra answers,
invalid answer shape, explicit uncertainty, no supporting block, invalid or
unavailable block choice, and engine validation/completeness failures. No raw
response values, quotes, text, IDs, input, secrets, stack traces, or exception
messages are retained. The ordinary hosted/public error surface is unchanged.

For a low quality rating, exact adverse evidence is valid (for example a
visible generic duty), but an unsupported r0/r1 answer is not promoted to a
verified score. The original prompt asks for the strongest supporting block;
choosing no block or explicit uncertainty is a plausible source of a terminal
weak-case failure, not a proved diagnosis without the original raw response.
The separately versioned editor-choice-v2 prompt candidate distinguishes evidence
supporting a rating from positive achievements, retains explicit uncertainty
for ungrounded cases, and refuses unrelated evidence. This changes wording, not
acceptance criteria; it requires independent live calibration to establish efficacy.
Any new live calibration requires independent approval; no reset or reuse of an
existing run, no extra calls and no automatic retry.
