# Release checks for Cloudflare previews and Firebase
Use the current **Preview 1** URL in the PR's Cloudflare comment. These
hosts are versioned, so a link from before a fix still serves the old build.
Do not reuse the production database or a real person's resume as a fixture.

| Check | Where | What it proves |
| --- | --- | --- |
| Populated resume, fixed paper pages, formatting, download and links | Chromium and iPhone-sized WebKit with fictional data | The UI and PDF preserve resume content; PDF preview links to the exact exported file. |
| Reader shell, missing publication, optional public fixture, unsigned workspace request | Deployed Cloudflare Preview | The edge reaches the right Worker and its private API still enforces sign-in. |
| Sign-in, refresh, sign-out and redirects | Local Firebase Auth Emulator (planned) | Repeatable browser coverage without Google passwords or live accounts. |
| Real Google sign-in, mobile callback and authenticated workspace | One stable Access-protected staging hostname and a dedicated Google test user (Google UI manual; workspace in CI) | Real Firebase signatures, Google provider claims, authorized domain/callback and staging D1 all work together. |

## Deployed smoke
Run **Deployed Cloudflare preview smoke** once the workflow is on GitHub's
default branch. Give it the latest Preview 1 URL. Optionally provide an
already-published, fictional resume slug in preview D1. A missing fixture
reports failure rather than silently treating the deployed positive test as
complete. When no fixture is configured, the job reports that it ran only the
reader shell and negative API cases.

In GitHub, configure a `resume-preview` environment limited to `main`.
Run the workflow from `main`, not the preview PR branch.

A Cloudflare Access **Service Auth** policy scoped to preview hosts and the
two GitHub Actions repository secrets below let CI reach the edge:
- `RESUME_PREVIEW_CF_ACCESS_CLIENT_ID`
- `RESUME_PREVIEW_CF_ACCESS_CLIENT_SECRET`

An Access token is not a Firebase credential. Never paste a Google password,
session cookie, or Firebase ID/refresh token into a PR or workflow input.
The test does not follow edge redirects with the Access headers.

## Firebase separation
The preview Worker and browser use `jobos-staging` and the preview D1
binding. Production retains its Firebase project and D1 binding. The browser
reads the preview config from the Worker; it does not fall back to production
auth when preview configuration is unavailable.

For a first real Google sign-in, enable the Google provider in
[staging Firebase Authentication](https://console.firebase.google.com/project/jobos-staging/authentication)
and add the exact preview hostname under Authorized domains. Preview URLs
change with deployments; a stable staging hostname is preferable for repeated
UI checks. The preview uses the staging Firebase-hosted auth handler; any
future same-origin redirect must be registered and tested separately.

For unattended authenticated API checks:
1. Sign a dedicated, non-admin Google test user into the staging Firebase
   project once, using a trusted setup session. Use only synthetic workspace
   data. Never use a production or personal refresh token.
2. Store that Firebase user's refresh token directly as
   `RESUME_PREVIEW_FIREBASE_REFRESH_TOKEN` in the `resume-preview`
   GitHub environment. Do not put it in chat, PRs, workflow inputs, or logs.
   If the key is HTTP-referrer restricted, use an appropriate API-restricted
   staging key for the CI exchange rather than broadening a production key.
3. Tick **Also verify a signed-in staging Firebase workspace** when running
   the workflow. The runner exchanges the refresh token directly with
   Firebase for a short-lived ID token, checks it targets staging and Google,
   then expects `POST /api/workspace` to return a workspace snapshot.
   A missing credential fails this requested check, rather than silently
   skipping it. Revoke the test user's sessions if its credential is exposed.

The Auth Emulator issues unsigned tokens and belongs in local tests only.
Neither an emulator token, a Firebase custom token, nor an Access service token
can stand in for Google sign-in. The deployed check covers real Firebase
verification and staging D1, not the Google popup or mobile callback.
