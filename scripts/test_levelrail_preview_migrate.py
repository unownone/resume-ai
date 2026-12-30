import copy
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).parent))
import levelrail_preview_migrate as gate

SHA = "a" * 64
ENV = {"PIPELINE_TRIGGER": "manual", "PIPELINE_INPUT_COMMIT_SHA": SHA}
RUN = {
    "id": 123, "run_number": 9, "run_attempt": 2,
    "head_sha": SHA, "head_branch": "main", "event": "push",
    "head_repository": {"full_name": gate.REPO}, "name": "Verify resume-ai",
    "path": ".github/workflows/verify.yml", "status": "completed", "conclusion": "success",
}
JOBS = {"total_count": 3, "jobs": [
    {"name": job, "status": "completed", "conclusion": "success", "head_sha": SHA}
    for job in sorted(gate.CHECKS)
]}
REF = {"ref": "refs/heads/main", "object": {"sha": SHA}}


def api(runs=None, jobs=None, ref=None, final=None):
    return Mock(side_effect=[
        copy.deepcopy(REF if ref is None else ref),
        {"workflow_runs": copy.deepcopy([RUN] if runs is None else runs)},
        copy.deepcopy(JOBS if jobs is None else jobs),
        copy.deepcopy(REF if final is None else final),
    ])


class LevelrailGateTests(unittest.TestCase):
    def test_manual_main_only(self):
        self.assertEqual(gate.trusted_metadata(ENV), SHA)
        for update in [
            {"PIPELINE_TRIGGER": "push"}, {"PIPELINE_TRIGGER": "webhook"},
            {"PIPELINE_REF": "refs/heads/feature"}, {"PIPELINE_REF": "main"},
            {"PIPELINE_SHA": "b" * 64}, {"PIPELINE_INPUT_COMMIT_SHA": "a" * 40},
            {"PIPELINE_INPUT_COMMIT_SHA": SHA + "\n"}, {"PIPELINE_INPUT_COMMIT_SHA": "A" * 64},
            {"PIPELINE_INPUT_COMMIT_SHA": "$()"}, {"PIPELINE_LOCAL": "true"},
        ]:
            with self.subTest(update=update), self.assertRaises(ValueError):
                gate.trusted_metadata(ENV | update)

    def test_exact_main_ci_and_all_jobs(self):
        mocked = api()
        gate.verify_current_main(SHA, mocked)
        self.assertEqual(mocked.call_count, 4)
        self.assertIn("head_sha=" + SHA, mocked.call_args_list[1].args[0])
        self.assertIn("/attempts/2/jobs", mocked.call_args_list[2].args[0])

    def test_stale_or_untrusted_runs_never_pass(self):
        invalid = [
            api(ref={"ref": "refs/heads/main", "object": {"sha": "b" * 64}}),
            api(runs=[]),
            api(runs=[RUN | {"event": "pull_request"}]),
            api(runs=[RUN | {"head_repository": {"full_name": "fork/resume-ai"}}]),
            api(runs=[RUN | {"head_sha": "b" * 64}]),
            api(runs=[RUN, RUN | {"run_attempt": 3, "status": "in_progress", "conclusion": None}]),
            api(jobs={"total_count": 2, "jobs": JOBS["jobs"][:2]}),
            api(jobs=JOBS | {"jobs": [JOBS["jobs"][0] | {"conclusion": "skipped"}, *JOBS["jobs"][1:]]}),
            api(jobs=JOBS | {"jobs": [JOBS["jobs"][0] | {"head_sha": "b" * 64}, *JOBS["jobs"][1:]]}),
            api(final={"object": {"sha": "b" * 64}}),
        ]
        for mocked in invalid:
            with self.subTest(mocked=mocked), self.assertRaises(ValueError):
                gate.verify_current_main(SHA, mocked)

    def test_preview_manifest(self):
        gate.local_preview()

    def test_preflight_never_receives_secret_or_calls_migrate(self):
        mock = Mock()
        gate.gate("preflight", ENV, verify=mock, checkout=mock, preview=mock, run=mock)
        self.assertEqual(mock.call_count, 3)
        for name in gate.SECRET_NAMES:
            blocked = Mock()
            with self.assertRaises(ValueError):
                gate.gate("preflight", ENV | {name: "synthetic"}, verify=blocked,
                          checkout=blocked, preview=blocked, run=blocked)
            blocked.assert_not_called()

    def test_only_preview_apply_and_minimal_credential_env(self):
        verify, checkout, preflight, run = Mock(), Mock(), Mock(), Mock()
        env = ENV | {
            "RESUME_PREVIEW_D1_TOKEN": "fictional-token",
            "RESUME_PREVIEW_CF_ACCOUNT_ID": gate.ACCOUNT_ID,
            "GITHUB_TOKEN": "must-not-cross", "CLOUDFLARE_API_TOKEN": "wrong-token",
            "WRANGLER_SEND_METRICS": "true", "PATH": "/usr/bin",
        }
        with patch.object(Path, "is_file", return_value=True):
            gate.gate("apply", env, verify=verify, checkout=checkout, preview=preflight, run=run)
        self.assertEqual(verify.call_count, 2)
        run.assert_called_once()
        args, kwargs = run.call_args
        self.assertEqual(args[0][-2:], ["preview", "--apply"])
        self.assertEqual(kwargs["env"], {"PATH": "/usr/bin", "CI": "true", "WRANGLER_SEND_METRICS": "false",
                                          "CLOUDFLARE_API_TOKEN": "fictional-token", "CLOUDFLARE_ACCOUNT_ID": gate.ACCOUNT_ID})
        self.assertTrue(kwargs["check"])

    def test_invalid_credentials_and_second_main_check_block_writes(self):
        for env in [ENV, ENV | {"RESUME_PREVIEW_D1_TOKEN": "fictional-token",
                                 "RESUME_PREVIEW_CF_ACCOUNT_ID": "invalid"}, ENV | {"RESUME_PREVIEW_D1_TOKEN": "fictional-token",
                                 "RESUME_PREVIEW_CF_ACCOUNT_ID": "b" * 32}]:
            run = Mock()
            with self.assertRaises(ValueError):
                gate.gate("apply", env, verify=Mock(), checkout=Mock(), preview=Mock(), run=run)
            run.assert_not_called()
        run = Mock()
        with patch.object(Path, "is_file", return_value=True), self.assertRaises(ValueError):
            gate.gate("apply", ENV | {"RESUME_PREVIEW_D1_TOKEN": "fictional-token", "RESUME_PREVIEW_CF_ACCOUNT_ID": gate.ACCOUNT_ID},
                      verify=Mock(side_effect=[None, ValueError("main moved")]),
                      checkout=Mock(), preview=Mock(), run=run)
        run.assert_not_called()

    def test_pipeline_is_manual_serial_approval_then_only_secret_step(self):
        text = (gate.ROOT / ".pipelines/resume-preview-migration.yaml").read_text()
        self.assertIn("  manual: {}", text)
        self.assertIn("name: commit_sha", text)
        self.assertIn("required: true", text)
        self.assertEqual(text.count("git init --object-format=sha256 source"), 2)
        self.assertEqual(text.count("git -C source fetch --depth=1 https://github.com/unownone/resume-ai.git refs/heads/main"), 2)
        self.assertEqual(text.count('test "${#sha}" -eq 64'), 2)
        self.assertNotIn('${{ inputs.', text)
        self.assertIn("cancel_in_progress: false", text)
        self.assertIn("approvers: root", text)
        self.assertIn("needs: [preflight]", text)
        self.assertIn("needs: [approve_preview]", text)
        self.assertIn("if: needs.approve_preview.result == 'success'", text)
        self.assertLess(text.index("preflight"), text.index("uses: approval"))
        self.assertLess(text.index("uses: approval"), text.index("secrets:"))
        for forbidden in ["pull_request:", "push:", "schedule:", "webhook:", "uses: deploy", "retries:", "production --apply"]:
            self.assertNotIn(forbidden, text)
        self.assertEqual(text.count("secrets:"), 1)


if __name__ == "__main__":
    unittest.main()
