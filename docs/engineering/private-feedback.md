# Private feedback

The workspace offers two independent actions. Choosing a star submits a rating. Send submits only the category and the note typed into the card. Neither action creates a public ticket, an email, a D1 record or a reply channel.

| Action | Same-origin POST | PostHog EU event | Allowed properties |
| --- | --- | --- | --- |
| Stars | /api/feedback/rating | resume_feedback_rating | rating (1–5), screen (resumes, editor, other) |
| Send | /api/feedback | resume_feedback_note | kind (feedback, bug, support), message (up to 300 characters) |

Each submission uses its own random event UUID for both the event and anonymous distinct ID. There is no account identifier or shared join key. Count events by rating and review notes only within the restricted project. Apply project access and retention controls to the message property.

The client omits credentials and referrers and excludes the card from autocapture. The Worker constructs a fresh request to the configured production EU project. It disables profiles and GeoIP and sets $ip to null. The edge address is used only for bounded in-memory rate limiting (five attempts per hour per isolate per address). There is no attachment, resume lookup or automatic diagnostic collection.

The card warns against sharing personal information or resume material. Both boundaries normalize whitespace and Unicode and reject common patterns for contact information, files, links, secrets and resume sections. Pattern checks cannot recognize every name or personal fact in free text. Treat submitted notes as potentially sensitive.

SDK opt-out, DNT, GPC and missing or nonproduction configuration prevent delivery. The card acknowledges only Worker-confirmed acceptance by the ingestion endpoint. This does not confirm later indexing. A failed note stays editable in the mounted card. Unchanged retries reuse the event UUID. The bounded isolate cache coalesces requests for up to one hour using a fingerprint. Across isolates deduplication depends on PostHog.

## Verification

Run `node --test server/rating.test.mjs server/private-feedback.test.mjs` and, against an isolated Vite instance, `BASE_URL=http://127.0.0.1:5212 node scripts/first-run-checks.mjs`. Tests mock delivery using fictional data. No production event is needed.
