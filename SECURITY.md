# Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/unownone/resume-ai/security/advisories/new) if enabled. Otherwise contact the maintainer privately through [ikr.one](https://ikr.one/) to arrange a secure channel. Keep sensitive details out of public issues.

Include the affected revision, impact and minimal reproduction using fictional data. Remove names, documents, access tokens, cookies and authorization URLs from logs and screenshots. Test only on systems and accounts you control.

## Development and deployment

- Keep the shared demo account on localhost. Never expose the development server or use real resumes in it.
- Use your own Firebase project, Cloudflare D1 bindings and analytics configuration for deployments. The included Firebase web configuration and PostHog ingestion token are visible to browsers. Restrict Firebase API usage and authorized domains in your provider console. Keep administrative credentials in the deployment secret store.
- Keep GitHub Actions credentials scoped to trusted deployments. Never run pull request code with production secrets.
- To review a release, fetch all branches and tags, then run Gitleaks 8 with redaction from the repository root.

  ```sh
  gitleaks git --redact --log-opts=--all --max-archive-depth=2 .
  npm audit
  ```

Review each match privately. If a credential is exposed, revoke or rotate it first, then coordinate cleanup of history, artifacts and logs before publishing. Deleting a file from the latest commit leaves earlier copies accessible.
