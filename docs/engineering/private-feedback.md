# Private feedback

## Anonymous ratings

An explicit star selection sends a single POST to `/api/feedback/rating`. The Worker uses the existing production EU project key for `resume_feedback_rating`. Properties are the integer rating (1–5) and screen (resumes, editor or other). The Worker disables profiles and GeoIP and sets $ip to null. A fresh UUID serves as event and anonymous distinct ID. Retries reuse it. Duplicate events are coalesced for up to an hour within a bounded isolate cache. Across isolates deduplication depends on PostHog. Count events by rating, not unique people.

The card excludes autocapture and sends no browser identity, page URL, credentials or request headers to PostHog. SDK opt-out, DNT, GPC, absent configuration or nonproduction prevent delivery. Display acceptance only after Worker confirmation. No text goes to analytics. Written notes may contain personal information, so they have a separate destination and no join key. Notes work independently of ratings.

## Written notes

The workspace posts to the same origin at `/api/feedback`. Guests and members use the same form. The request omits account credentials and the page path. The Worker checks Origin, JSON, size and an exact field allowlist. A 201 response follows a successful insert. A failed send keeps the message in the open form. Retrying after a network timeout can produce a duplicate.

Migration 0010 adds `private_feedback` to the existing D1 binding. It follows the existing startup schema process and local SQLite initialization. No new service or secret is required. There is no HTTP or MCP read route, automatic email, public ticket or external forwarding.

## Operator workflow

Only trusted database operators should have access. Review the queue in the environment's private D1 console. Start with metadata, then open one record by ID using a bound parameter. Treat text and email as untrusted and potentially sensitive. Never render submitted HTML. Match bugs to engineering, suggestions to product and questions to support. Reply manually only when a contact address was provided. Do not copy submissions to external trackers.

```sql
SELECT id, kind, created_at FROM private_feedback ORDER BY created_at DESC LIMIT 50;
```

The message (up to 1,500 characters) and category are required. The card sends only these two fields. The API retains optional email and diagnostic fields for compatibility, unused by this UI. No automatic resume attachment, full URL, browser fingerprint, account ID or token is included. Free text may contain personal information. Operators must decide retention and deletion ownership before rollout. Rows persist until deleted. No automatic purge or notification job is configured.

The edge address is used only in a bounded in-memory rate limiter (five accepted attempts per hour per address per Worker isolate). Isolates can restart or run in parallel, and local requests without an edge address bypass this limit. Monitor volume and use edge rate limits if necessary.

## Verification

Run `node --test server/rating.test.mjs server/private-feedback.test.mjs server/startup-schema.test.mjs`. With an isolated local SQLite database and Vite running on loopback, run `BASE_URL=http://127.0.0.1:5253 node scripts/first-run-checks.mjs`. The browser test writes synthetic feedback locally. Set `FIRST_RUN_SHOTS` to a disposable output directory for screenshots.
