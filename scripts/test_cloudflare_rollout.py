import io
import json
import unittest
from unittest.mock import patch

import cloudflare_rollout as rollout

SHA = "a" * 64
AUTH = {"CLOUDFLARE_API_TOKEN": "fake", "CLOUDFLARE_ACCOUNT_ID": "fake"}
PROD = {**AUTH, "WORKERS_CI": "1", "WORKERS_CI_BRANCH": "main", "WORKERS_CI_BUILD_UUID": "test",
        "WORKERS_CI_COMMIT_SHA": SHA, "RESUME_CF_MANAGED_DEPLOY_ENABLED": "true",
        "RESUME_CF_SINGLE_BUILD_VERIFIED": "true"}
PREVIEW = {**AUTH, "RESUME_CF_PREVIEW_MIGRATIONS_ENABLED": "true", "RESUME_CF_PREVIEW_EXACT_SHA": SHA}


class RolloutTests(unittest.TestCase):
    def test_production_fail_closed(self):
        for key in PROD:
            with self.subTest(key=key), patch.object(rollout, "run") as run:
                env = {k: v for k, v in PROD.items() if k != key}
                with self.assertRaises(ValueError):
                    rollout.rollout("production", env)
                run.assert_not_called()

    def test_preview_refuses_automatic_build(self):
        with patch.object(rollout, "run") as run:
            with self.assertRaises(ValueError):
                rollout.rollout("preview", {**PREVIEW, "WORKERS_CI": "1"})
            run.assert_not_called()

    def test_preview_only_apply(self):
        with patch.object(rollout, "run") as run, patch.object(rollout, "assert_current_main"), patch.object(rollout, "verify_ci"):
            rollout.rollout("preview", PREVIEW)
            self.assertEqual([c.args for c in run.call_args_list][-1],
                             ("python3", "scripts/d1_migrate.py", "preview", "--apply"))
            self.assertTrue(run.call_args.kwargs["remote"])
            self.assertFalse(any("deploy" in c.args for c in run.call_args_list))

    def test_production_after_build_and_migration(self):
        with patch.object(rollout, "run") as run, patch.object(rollout, "assert_current_main") as main, patch.object(rollout, "verify_ci") as ci:
            rollout.rollout("production", PROD)
            self.assertEqual([c.args for c in run.call_args_list][-3:], [
                ("npm", "run", "build"),
                ("python3", "scripts/d1_migrate.py", "production", "--apply"),
                ("node_modules/.bin/wrangler", "deploy")])
            self.assertEqual(main.call_count, 3)
            self.assertEqual(ci.call_count, 3)

    def test_migration_error_stops_deploy(self):
        def fail(*args, **kwargs):
            if "--apply" in args:
                raise RuntimeError("schema verification failed")
        with patch.object(rollout, "run", side_effect=fail) as run, patch.object(rollout, "assert_current_main"), patch.object(rollout, "verify_ci"):
            with self.assertRaises(RuntimeError):
                rollout.rollout("production", PROD)
            self.assertFalse(any("deploy" in c.args for c in run.call_args_list))

    def test_stale_main_stops_before_remote(self):
        with patch.object(rollout, "run") as run, patch.object(rollout, "verify_ci"), patch.object(rollout, "assert_current_main", side_effect=[None, ValueError("stale")]):
            with self.assertRaises(ValueError):
                rollout.rollout("production", PROD)
            self.assertFalse(any(c.kwargs.get("remote") for c in run.call_args_list))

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
