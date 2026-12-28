# Owner evidence feedback (IKR-83)

This is a private, immutable **ignore/restore action log for the exact evidence item**, not a generated edit suggestion, a finding-resolution judgement, or an evaluation change. Two spans from the same block remain independent; the same exact range cited by several dimensions is one displayed item. The existing on-device deterministic matcher remains local and unpersisted. A local preview that has not been explicitly saved, and guest reviews, do not send feedback.

A saved account review opens its feedback state on demand. The `/api/reviews/feedback/list` and `/api/reviews/feedback/action` POST routes are same-origin Firebase account-only. They do not require hosted AI availability or mint a credit. The server authorizes the stored local or committed hosted result, verifies its digest and exact saved source revision, and checks every displayed span against canonical redacted visible text. The action is constrained to one real span. Only the current unlocked saved head can be changed; dirty/stale, template lock and resume lock are read-only. Historical states remain readable when the source revision exists. Existing hosted owner privacy deletion behavior is unchanged.

Migration 0007 requires the base workspace schema and migrations 0002–0006. When absent or incomplete the UI simply cannot persist evidence feedback; the score/result still displays and offline evidence remains usable. Read-only readiness checks require the event table, indexes, all three cleanup triggers and expected columns. Every action rechecks readiness. A normal deployment does not apply numbered D1 migrations.

The append-only sidecar contains the opaque result digest and span key, owner/draft/revision, action, prior event ID, idempotency request ID, server timestamp and monotonic event order. It contains no raw evidence quote, JD, model key, score or provider usage. Atomic insertion checks the head revision, lock, result ownership/existence and expected event version; duplicate identical requests return authoritative current state and conflicting versions are rejected. A result or revision deletion cascades related events. Limits are 512 events per review and 10,000 per account. No score, resume revision, publication, hosted result, grant, allocation or usage row is mutated.

The Destiny evidence action changes only after a verified server receipt; on an ambiguous response it reads existing state, never auto-resubmits a write. Scope changes discard stale requests. Tags and edits remain separate decisions.

Test with synthetic SQLite and Miniflare D1 tests; real browser local saved-result actions cover separate spans in the same block, reopening the persisted state, restoration, and deletion at desktop and mobile widths. No remote migration or provider activation is part of this change.

## Suggestions

For a bound current review, the inspector shows up to two quality prompts. Only complete sub-maximal ratings with a cited range qualify. Lower ratings come first, with rubric order breaking ties. The same UTF-16 range appears once. The versioned copy asks for an owner check and supplies no new claims. **View evidence** selects the original article. Stale and unbound reviews retain their original readout without current recommendations.

Offline and guest suggestions are read-only. For saved reviews the existing feedback list accepts `suggestions: true`. An action adds a versioned `suggestionId` alongside the exact range. The server recomputes the rules from the authorized immutable result. A domain-separated digest binds the rule ID, result digest and range. Changing recommendation semantics requires a new ID. Evidence and suggestion events have independent prior-event checks and share request uniqueness, caps, readiness and cleanup triggers. No text is added to feedback storage. No new migration, MCP action, provider request or credit is needed.

Run `node scripts/ci-browser.mjs review-local-preview-checks review-local-preview-built-checks` after a build. Set `REVIEW_SCREENSHOT_DIR` to capture the fictional inspector at 1440, 390 and 320 pixels.
