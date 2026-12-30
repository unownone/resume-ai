# Cloudflare Builds configuration reconciliation (read-only)

The versioned desired configuration is `config/cloudflare-builds-release.json`.
Run the drift planner privately, from the exact approved release checkout:
```sh
python3 scripts/cloudflare_builds_plan.py --live
```
It pins the known Cloudflare account ID and reads `CLOUDFLARE_ACCOUNT_ID` and a separate user-owned
`RESUME_CF_CONFIG_READ_TOKEN` from the process environment. Do not add these
credentials to source control, GitHub or logs. Existing suitable read-only
credentials may be used; creating any new access requires approval. Use
Cloudflare's Workers CI Read and Workers Scripts Read permissions for these GET
operations. Account-owned tokens are not accepted by the Builds API.

The planner reads Worker identity, exact Git repository binding, production
settings, preview base settings, and individual existing preview settings.
It refuses incomplete inventories, malformed data, unexpected identities,
and API redirects or failures. If the API lists more than one page, collect a
complete private snapshot using documented pagination before continuing.
Offline mode consumes a complete private JSON snapshot with
`account_id` (the selected account), `worker` (id/tag from Workers Scripts), `config` (GET build settings result)
and `previews` (all individual GET preview results); use
`python3 scripts/cloudflare_builds_plan.py --snapshot /private/path.json`.
Do not commit snapshots, which may include plaintext build variables.

The output contains desired nonsecret values, known variable names, counts,
and manual checks, never raw configuration or credential values. A nonzero
exit is intentional even for zero drift: API metadata does not prove token
scope, plan concurrency, deployment authorization or live resource isolation. GitHub account ID in the versioned spec is checked against the provider metadata; if Cloudflare reports a different identifier format, stop and verify from the live API rather than weakening identity checks.
The default preview-only plan leaves production activation false. A production
plan can be viewed with `--production-plan` after preview proof, but this is
not an authorization or apply mode. No remote writes exist in this tool.

## One-time operator bootstrap

1. Confirm the Free-plan single concurrent build and no other migration writers.
2. Confirm production token and ordinary branch-preview token are distinct;
   review actual permissions in Cloudflare. The current shared broad token is
   not proof of isolation. Ordinary branch builds must have no D1 migration
   credential, smoke secrets, or access to production resources. If Cloudflare
   cannot restrict ordinary build authority adequately, keep automatic branch
   previews disabled until isolated.
3. Ensure all existing preview settings are checked individually; changing only
   preview base affects new previews, not necessarily existing ones. Do not
   assign migration or smoke variables to arbitrary branch builds.
4. Keep production automatic deploy disabled during bootstrap. Once code is
   merged and the separate activation approval is granted, reconcile settings
   in Cloudflare in the order prescribed by the rollout runbook. Use the
   preview-only flag first. Never copy secret values into a saved snapshot
   or overwrite the complete environment map; API GET omits secret values.
   If the dashboard or API cannot preserve existing variables, stop.
5. Verify named release preview uses the isolated D1 database and Firebase
   staging, and real smoke passes before production activation. The build
   config metadata alone is not live binding proof.

Official reference: [Cloudflare Workers Builds API](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/).
