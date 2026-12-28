# Private review skills and targets

**Skills and targets** opens inside a current review. The editor offers up to three literal mentions from cited, positively rated quality evidence. It uses a small versioned vocabulary in `packages/review/skill-proposals.ts`. Neither job criteria nor unquoted text can propose a skill. The full cited range supplies context. Literal matching can miss wording or negation. Owner approval records a choice, never independent proof of competence. BYOK provenance remains self-reported.

**Approve** and **Dismiss** apply to this exact proposal and source. **Undo approval** and **Restore skill** return it to proposed. Nothing changes the draft, score, publication, evidence feedback, suggestion feedback or credits. Offline imports and guests see proposed skills only. Unbound and stale results do not offer the controls.

**My targets** is private draft-level intent. Enter up to six comma-separated labels of up to 40 characters each. Clear and save to remove all. A target never becomes evidence, even if it has the same wording as an approved skill. After deleting the last review, open **Saved local reviews** and **My targets** to edit them. Ordinary workspace data has no separate, private tag field. Targets stay outside the draft, facts, public view, exports, analytics and MCP.

## Persistence and rollout

The existing same-origin authenticated feedback boundary handles POST `/api/reviews/feedback/tags`. Opening the section lists current state. Writes carry an opaque request ID and the prior event ID for that proposal or target list. The server authorizes the source, recomputes proposal and range, and checks the current unlocked revision in the write. No quoted text or JD is included in tag requests. After an ambiguous result, reopen to read current state before deciding whether to retry.

Migration 0008 follows 0002–0007. It adds private tables, indexes and cleanup triggers. A decision references the owner, draft, revision, review, result digest, versioned proposal and exact evidence key. Deleting the source or its revision removes its decisions. Replacement clears superseded target text. Draft removal clears both streams. A future rule change must use a new ID. No production migration is part of this PR.

1. Run the synthetic SQLite and local D1 tests and build. Run `REVIEW_SCREENSHOT_DIR=/tmp/review-tags node scripts/ci-browser.mjs review-local-preview-checks review-local-preview-built-checks` with Chromium available.
2. On an independently authorized isolated staging database, check the missing-schema state before applying 0008. Private tag writes must be unavailable. Verify all migration objects before testing.
3. Use a fictional saved review. Approve, undo, dismiss and restore. Save separate targets, then reopen, lock, edit and delete the review. Verify source decisions disappear and targets remain. Check cross-account denial and draft cleanup. Confirm zero provider and credit activity.
4. If readiness or cleanup fails, stop rollout. Roll back application code and retain the additive tables pending operator review. Hosted activation is independent.
