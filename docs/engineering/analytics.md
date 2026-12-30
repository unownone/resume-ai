# Product analytics

Resume AI sends privacy-scrubbed PostHog events from the browser and from the Worker. Session recording stays off. Resume text, file names, emails, phone numbers, OAuth parameters and tool arguments are never event properties.

## What is collected

Explicit [workspace feedback](private-feedback.md) uses separate anonymous Worker requests. Only Send includes a short user-entered note and category. These requests never use browser analytics identity.

Browser events go through the first-party `/ingest` proxy on `resumes.ikr.one` to PostHog EU. The proxy forwards only allowlisted PostHog paths, strips app cookies and non-PostHog `Authorization` headers, and rejects every other path.

`product` and `environment` are attached on every event, including after identity changes. Signed-in identity is the raw Firebase UID, shared with jobOS and ikr.one through the `.ikr.one` cookie. Cookie identity wins on conflict. Resume AI does not reset analytics on a signed-out page load, because a person signed in only on another `.ikr.one` app may already own that cookie. Logout and account switches reset, then identify the new UID.

Preview, localhost and other non-production hosts do not initialize PostHog and do not write the shared production cookie.

## Internal traffic

Owner browsers and manual checks can be marked without putting personal details in the repo:

1. Open any Resume AI URL with `?ra_internal=1`. The browser stores `resume-ai:analytics-internal=1`.
2. Later events include `internal: true` and `$internal_or_test_user: true`.
3. Clear the mark with `?ra_internal=0`.

In PostHog, filter out internal traffic with `internal is not true` or `$internal_or_test_user is not true`.

Automated browsers (`navigator.webdriver`) do not initialize analytics. The repository's preview smoke checks are HTTP requests and never load the analytics bundle. Local and CI browser suites run on loopback hosts, which also stay silent.

## Event catalog

| Event | Where | Notes |
| --- | --- | --- |
| `$pageview` / `$pageleave` | Browser | App, Learn and template pages |
| `learn_article_viewed` | Learn | Published article slug and category |
| `learn_example_opened` | Learn | Sample opened from a guide |
| `template_downloaded` | Templates | Format and public template slug |
| `resume_created` | Browser or MCP | `source`: `blank`, `import`, `sample`, `auto_sample`. MCP sets `source: server` |
| `import_started` / `import_failed` | Browser | Format only; no file name |
| `resume_edited` | Browser | Once per draft in the tab |
| `template_changed` | Browser | Design change on the open draft |
| `resume_forked` | Browser or MCP | |
| `export_opened` / `resume_exported` / `export_failed` | Browser or MCP | Owner exports. MCP exports are server-tagged |
| `published_resume_downloaded` | Browser | Viewer download of a published resume |
| `resume_published` | Browser or MCP | |
| `sign_in_started` / `sign_in_completed` / `sign_in_failed` | Browser | No email or name |
| `draft_saved_to_account` | Browser | Guest draft copied after sign-in |
| `mcp_oauth_connected` / `mcp_oauth_disconnected` | Worker | Client label only |
| `mcp_tool_called` | Worker | Tool name, client, success, duration |
| `review_started` | Worker | Channel `web` or `mcp` |

Server events use the Firebase UID as `distinct_id` and `source: server` so they join the same person without double-counting browser actions. They are sent with `waitUntil` and only on the production host.

## Manual setup

- Confirm the production Worker still has `VITE_POSTHOG_KEY` and `VITE_POSTHOG_HOST`.
- After deploy, open `https://resumes.ikr.one/ingest/array/<project-token>/config.js` and confirm it returns JavaScript.
- In PostHog, add the internal-traffic filter above and keep authorized URLs limited to owned hosts.
- jobOS and ikr.one still need the same cookie-wins defaults; that alignment is separate from this repository.
