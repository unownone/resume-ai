import io
import json
import unittest
from unittest.mock import patch

import cloudflare_rollout as rollout

SHA = "a" * 64
AUTH = {"CLOUDFLARE_API_TOKEN": "fake", "CLOUDFLARE_ACCOUNT_ID": rollout.ACCOUNT,
        **{k: "fake" for k in rollout.SMOKE_KEYS},
        "RESUME_SMOKE_MCP_CONSENT_ENABLED": "true", "RESUME_SMOKE_MCP_CLIENT_ID": "aaaaaaa1-1111-4111-8111-aaaaaaaaaaaa"}
PROD = {**AUTH, "WORKERS_CI": "1", "WORKERS_CI_BRANCH": "main", "WORKERS_CI_BUILD_UUID": "test",
        "WORKERS_CI_COMMIT_SHA": SHA, "RESUME_CF_MANAGED_DEPLOY_ENABLED": "true",
        "RESUME_CF_PREVIEW_MIGRATIONS_ENABLED": "true", "RESUME_CF_SINGLE_BUILD_VERIFIED": "true"}
PREVIEW = {**PROD, "RESUME_CF_MANAGED_DEPLOY_ENABLED": "false"}
URL = "https://394f315a-release-gate.resumes-preview.ikr.one"
DEPLOY = {"id": "b"*32, "urls": [URL], "env": {
    "DB": {"type": "d1", "database_id": rollout.PREVIEW_D1},
    "FIREBASE_PROJECT": {"type": "plain_text", "text": "jobos-staging"},
    "ASSETS": {"type": "assets"}}, "annotations": {"workers/tag": SHA}}
RESULT = {"type": "preview", "version": 1, "worker_name": rollout.WORKER,
          "preview_name": rollout.PREVIEW, "preview_slug": rollout.PREVIEW,
          "preview_id": "c"*32, "deployment_id": DEPLOY["id"], "deployment_urls": [URL],
          "preview_urls": ["https://release-gate.resumes-preview.ikr.one"]}


class RolloutTests(unittest.TestCase):
    def test_production_fail_closed(self):
        for key in PROD:
            if key == "RESUME_CF_MANAGED_DEPLOY_ENABLED":
                continue
            with self.subTest(key=key), patch.object(rollout, "run") as run:
                env = {k: v for k, v in PROD.items() if k != key}
                with self.assertRaises(ValueError):
                    rollout.rollout("release", env)
                run.assert_not_called()

    def test_preview_requires_trusted_main(self):
        for env in ({**PREVIEW, "WORKERS_CI_BRANCH": "feature/pr"},
                    {**PREVIEW, "WORKERS_CI": ""},
                    {**PREVIEW, "CLOUDFLARE_ACCOUNT_ID": "wrong"},
                    {**PREVIEW, "RESUME_CF_MANAGED_DEPLOY_ENABLED": "yes"},
                    {**PREVIEW, "RESUME_SMOKE_MCP_CONSENT_ENABLED": "false"},
                    {**PREVIEW, "RESUME_SMOKE_MCP_CLIENT_ID": "invalid"}):
            with patch.object(rollout, "run") as run:
                with self.assertRaises(ValueError):
                    rollout.rollout("release", env)
                run.assert_not_called()

    def execute(self, env, fail=None):
        completed = []
        def mocked_run(*args, **kwargs):
            completed.append(args)
            if fail is not None and fail in args:
                raise RuntimeError("failure")
        with patch.object(rollout, "run", side_effect=mocked_run), patch.object(rollout, "assert_current_main"), patch.object(rollout, "verify_ci"), patch.object(rollout, "check_existing_preview"), patch.object(rollout, "deploy_preview", return_value=URL):
            if fail:
                with self.assertRaises(RuntimeError):
                    rollout.rollout("release", env)
            else:
                rollout.rollout("release", env)
        return completed

    def test_preview_only(self):
        calls = self.execute(PREVIEW)
        self.assertEqual(calls[-2:], [
            ("python3", "scripts/d1_migrate.py", "preview", "--apply"),
            ("python3", "scripts/cloudflare_preview_smoke.py", "--url", URL, "--sha", SHA)])
        self.assertNotIn(("python3", "scripts/d1_migrate.py", "production", "--apply"), calls)
        self.assertNotIn(("node_modules/.bin/wrangler", "deploy"), calls)

    def test_production_after_smoke(self):
        calls = self.execute(PROD)
        self.assertEqual(calls[-3:], [
            ("python3", "scripts/cloudflare_preview_smoke.py", "--url", URL, "--sha", SHA),
            ("python3", "scripts/d1_migrate.py", "production", "--apply"),
            ("node_modules/.bin/wrangler", "deploy")])

    def test_failure_stops_production(self):
        for fail in ("--apply", "scripts/cloudflare_preview_smoke.py"):
            calls = self.execute(PROD, fail)
            self.assertNotIn(("python3", "scripts/d1_migrate.py", "production", "--apply"), calls)
            self.assertNotIn(("node_modules/.bin/wrangler", "deploy"), calls)

    def test_stale_main_stops_before_remote(self):
        with patch.object(rollout, "run") as run, patch.object(rollout, "verify_ci"), patch.object(rollout, "assert_current_main", side_effect=[None, ValueError("stale")]):
            with self.assertRaises(ValueError):
                rollout.rollout("release", PROD)
            self.assertFalse(any(c.kwargs.get("remote") for c in run.call_args_list))

    def test_guarded_preview_metadata(self):
        with patch.object(rollout, "run", return_value=json.dumps(RESULT)), patch.object(rollout, "cloudflare_get", return_value=DEPLOY):
            self.assertEqual(rollout.deploy_preview(SHA, PROD), URL)
        for changed in ({**DEPLOY, "id": "x"},
                        {**DEPLOY, "annotations": {}},
                        {**DEPLOY, "env": {**DEPLOY["env"], "TYPESAFE_API_KEY": {"type": "secret_text"}}},
                        {**DEPLOY, "env": {**DEPLOY["env"], "DB": {"type": "d1", "database_id": "wrong"}}},
                        {**DEPLOY, "urls": ["https://resumes.ikr.one/"]}):
            with patch.object(rollout, "run", return_value=json.dumps(RESULT)), patch.object(rollout, "cloudflare_get", return_value=changed):
                with self.assertRaises(ValueError):
                    rollout.deploy_preview(SHA, PROD)

    def test_smoke_credentials_isolated(self):
        with patch.dict(rollout.os.environ, PROD), patch.object(rollout.subprocess, "run") as proc:
            rollout.run("python3", "scripts/cloudflare_preview_smoke.py", smoke=True)
            self.assertEqual(set(proc.call_args.kwargs["env"]) & set(PROD), set(rollout.SMOKE_KEYS))
            rollout.run("npm", "ci")
            self.assertFalse(set(rollout.SMOKE_KEYS) & set(proc.call_args.kwargs["env"]))
            self.assertNotIn("CLOUDFLARE_API_TOKEN", proc.call_args.kwargs["env"])
            rollout.run("node_modules/.bin/wrangler", "deploy", remote=True)
            self.assertFalse(set(rollout.SMOKE_KEYS) & set(proc.call_args.kwargs["env"]))

    def test_ci_waits_for_exact_success_and_stops_stale(self):
        done = {"status": "completed", "conclusion": "success", "id": 42}
        with patch.object(rollout, "exact_ci_run", side_effect=[None, {"status": "queued"}, done]), patch.object(rollout.time, "sleep") as sleep, patch.object(rollout, "assert_current_main") as current:
            rollout.verify_ci(SHA, wait_seconds=360)
            self.assertEqual(sleep.call_count, 2)
            self.assertEqual(current.call_count, 2)
        with patch.object(rollout, "exact_ci_run", return_value=None), patch.object(rollout.time, "sleep"), patch.object(rollout, "assert_current_main", side_effect=ValueError("stale")):
            with self.assertRaisesRegex(ValueError, "stale"):
                rollout.verify_ci(SHA, wait_seconds=360)
        with patch.object(rollout, "exact_ci_run", return_value={"status": "completed", "conclusion": "failure"}), patch.object(rollout.time, "sleep") as sleep:
            with self.assertRaisesRegex(ValueError, "failed"):
                rollout.verify_ci(SHA, wait_seconds=360)
            sleep.assert_not_called()

    def test_ci_exact_latest(self):
        record = {"head_sha": SHA, "head_branch": "main", "event": "push",
                  "name": "Verify resume-ai", "head_repository": {"full_name": "unownone/resume-ai"},
                  "status": "completed", "conclusion": "success", "created_at": "2026-01-01", "id": 1}
        for runs, okay in [([record], True), ([{**record, "head_sha": "b"*64}], False),
                           ([record, {**record, "created_at": "2026-01-02", "id": 2, "status": "in_progress"}], False)]:
            with patch.object(rollout.urllib.request, "urlopen", return_value=io.BytesIO(json.dumps({"workflow_runs": runs}).encode())):
                if okay:
                    rollout.verify_ci(SHA)
                else:
                    with self.assertRaises(ValueError):
                        rollout.verify_ci(SHA)


if __name__ == "__main__":
    unittest.main()
