# Release checks for Cloudflare previews and Firebase
Use the current **Preview 1** URL in the PR's Cloudflare comment. These
hosts are versioned, so a link from before a fix still serves the old build.
Do not reuse the production database or a real person's resume as a fixture.

| Check | Where | What it proves |
| --- | --- | --- |
| Populated resume, fixed paper pages, formatting, download and links | Chromium and iPhone-sized WebKit with fictional data | The UI and PDF preserve resume content; PDF preview links to the exact exported file. |
| Reader shell, missing publication, optional public fixture, unsigned workspace request | Deployed Cloudflare Preview | The edge reaches the right Worker and its private API still enforces sign-in. |
| Sign-in, refresh, sign-out and redirects | Local Firebase Auth Emulator (planned) | Repeatable browser coverage without Google passwords or live accounts. |
| Real Google sign-in, mobile callback and authenticated workspace | One stable Access-protected staging hostname and a dedicated Google test user (manual until provisioned) | Real Firebase signatures, Google provider claims, authorized domain/callback and staging D1 all work together. |

## Deployed smoke
Run **Deployed Cloudflare preview smoke** once the workflow is on GitHub's
default branch. Give it the latest Preview 1 URL. Optionally provide an
already-published, fictional resume slug in preview D1. A missing fixture
reports failure rather than silently treating the deployed positive test as
complete. When no fixture is configured, the job reports that it ran only the
reader shell and negative API cases.

A Cloudflare Access **Service Auth** policy scoped to preview hosts and the
two GitHub Actions repository secrets below let CI reach the edge:
- `RESUME_PREVIEW_CF_ACCESS_CLIENT_ID`
- `RESUME_PREVIEW_CF_ACCESS_CLIENT_SECRET`

An Access token is not a Firebase credential. Never paste a Google password,
session cookie, or Firebase ID/refresh token into a PR or workflow input.
The test does not follow edge redirects with the Access headers.

## Firebase separation
Create a dedicated staging Firebase project/web app and use the stable
staging origin in its Authorized domains. If the same-origin helper is
enabled, register that exact staging callback. Match the frontend Firebase
configuration and the Worker's `FIREBASE_PROJECT` to the staging project;
use isolated staging D1. Test with a dedicated account and a populated,
fictional two-page resume, then verify the downloaded file and sign out.

The Auth Emulator issues unsigned tokens and is appropriate only for local
tests. Do not make the deployed Worker accept emulator tokens or relax its
issuer, audience, or Google provider checks. Firebase custom-token sign-in
is also not equivalent to signing in with the Google provider. Firebase
emulator automation and the real Google release check are deliberately
separate from the Cloudflare edge smoke.

For an unattended positive staging check later, a trusted runner can obtain a
Google credential for the dedicated staging test account through the normal
OAuth flow, exchange it through the Firebase Google provider, and use the
short-lived Firebase ID token to assert `POST /api/workspace` returns 200.
Keep that credential isolated from general PR jobs and do not print it.
This covers deployed token verification and staging D1, not Google's popup.
