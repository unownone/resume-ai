"""One-shot preview-only Levelrail gate. No GitHub credential or Worker deployment."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

import d1_migrate

ROOT = Path(__file__).resolve().parents[1]
REPO = "unownone/resume-ai"
API = f"https://api.github.com/repos/{REPO}"
ACCOUNT_ID = "a54168b3a7ea327376ff06d24b204c00"
PREVIEW_DB = ("resume-ai-preview", "6defa5f4-1ab4-43ff-94e6-467c2c951cf6")
KNOWLEDGE_HASH = "d37881da19ed3759e097339d2da235bfcce942af36a2d59ee04deda9fb13c276"
CHECKS = {"checks", "Resume fidelity (synthetic)", "Resume strict transfer matrix"}
SECRET_NAMES = {"RESUME_PREVIEW_D1_TOKEN", "RESUME_PREVIEW_CF_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"}
BASE_ENV = {"PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "CI", "SSL_CERT_FILE", "SSL_CERT_DIR"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Unexpected GitHub API redirect")


def fetch_json(path):
    request = Request(API + path, headers={
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "resume-ai-levelrail-preview-gate",
    })
    with build_opener(NoRedirect).open(request, timeout=30) as response:
        content = response.read(2_000_001)
        if len(content) > 2_000_000:
            raise ValueError("GitHub API response exceeded limit")
        return json.loads(content)


def trusted_metadata(env):
    sha = env.get("PIPELINE_INPUT_COMMIT_SHA", "")
    if (
        env.get("PIPELINE_TRIGGER") != "manual"
        or env.get("PIPELINE_REF", "") not in {"", "refs/heads/main"}
        or env.get("PIPELINE_SHA", "") not in {"", sha}
        or env.get("PIPELINE_LOCAL") == "true"
        or not re.fullmatch(r"[0-9a-f]{64}", sha)
    ):
        raise ValueError("Only a remote Levelrail manual exact current-main SHA input is permitted")
    return sha


def clean_env(env):
    return {key: val for key, val in env.items() if key in BASE_ENV}


def current_checkout(sha, root=ROOT, env=None):
    for args, expected in [
        (["rev-parse", "--show-object-format"], "sha256"),
        (["rev-parse", "HEAD"], sha),
        (["status", "--porcelain", "--untracked-files=no"], ""),
    ]:
        result = subprocess.run(
            ["git", *args], cwd=root, env=clean_env(os.environ if env is None else env),
            text=True, capture_output=True, check=True,
        )
        if result.stdout.strip() != expected:
            raise ValueError("Checkout is not the exact clean pipeline SHA")


def verify_current_main(sha, fetch=fetch_json):
    ref = fetch("/git/ref/heads/main")
    if ref.get("ref") != "refs/heads/main" or ref.get("object", {}).get("sha") != sha:
        raise ValueError("Current main moved; start a new run after its CI completes")
    query = urlencode({"branch": "main", "event": "push", "head_sha": sha, "per_page": 10})
    runs = fetch("/actions/workflows/verify.yml/runs?" + query).get("workflow_runs", [])
    matching = [
        r for r in runs
        if r.get("head_sha") == sha
        and r.get("head_branch") == "main"
        and r.get("event") == "push"
        and r.get("head_repository", {}).get("full_name") == REPO
        and r.get("name") == "Verify resume-ai"
        and r.get("path") == ".github/workflows/verify.yml"
    ]
    if not matching:
        raise ValueError("No exact main push Verify resume-ai workflow run")
    run = max(matching, key=lambda r: (r["run_number"], r["run_attempt"]))
    if run.get("status") != "completed" or run.get("conclusion") != "success":
        raise ValueError("Latest exact main push Verify resume-ai is not green")
    run_id, attempt = run["id"], run["run_attempt"]
    if type(run_id) is not int or type(attempt) is not int or run_id < 1 or attempt < 1:
        raise ValueError("Invalid workflow identity")
    jobs = fetch(f"/actions/runs/{run_id}/attempts/{attempt}/jobs?per_page=100")
    if jobs.get("total_count") != len(CHECKS):
        raise ValueError("Unexpected Verify job count")
    job_list = jobs.get("jobs", [])
    if len(job_list) != len(CHECKS) or {j.get("name") for j in job_list} != CHECKS:
        raise ValueError("Missing exact required Verify jobs")
    if any(j.get("status") != "completed" or j.get("conclusion") != "success" or j.get("head_sha") != sha for j in job_list):
        raise ValueError("Required Verify job is not green for this commit")
    # Recheck current main after reading CI evidence.
    if fetch("/git/ref/heads/main").get("object", {}).get("sha") != sha:
        raise ValueError("Main moved during verification")
    print(f"Verified exact main push CI run {run_id} attempt {attempt} ({sha})")


def local_preview(root=ROOT):
    if d1_migrate.TARGETS.get("preview") != PREVIEW_DB:
        raise ValueError("Preview target changed")
    paths = d1_migrate.migration_paths(root)
    d1_migrate.target_config("preview", root)
    known = root / "migrations/0009_knowledge_graph.sql"
    if known not in paths or hashlib.sha256(known.read_bytes()).hexdigest() != KNOWLEDGE_HASH:
        raise ValueError("Approved knowledge migration changed or missing")
    expected = d1_migrate.expected_schema(paths)
    print(f"Preview {PREVIEW_DB[0]}: {len(paths)} contiguous migrations; {len(expected)} expected schema objects")


def gate(phase, env, *, verify=verify_current_main, checkout=current_checkout,
         preview=local_preview, run=subprocess.run):
    sha = trusted_metadata(env)
    if phase == "preflight":
        if any(env.get(key) for key in SECRET_NAMES):
            raise ValueError("Cloudflare credential is present before approval")
    elif phase != "apply":
        raise ValueError("Invalid gate phase")
    checkout(sha, env=env)
    verify(sha)
    preview()
    if phase == "preflight":
        print("Read-only preflight passed; no remote D1 request")
        return
    # The Levelrail approval is the only producer of these step-local secrets.
    token = env.get("RESUME_PREVIEW_D1_TOKEN", "")
    account_id = env.get("RESUME_PREVIEW_CF_ACCOUNT_ID", "")
    if not token.strip() or account_id != ACCOUNT_ID:
        raise ValueError("Missing or malformed isolated preview D1 credential metadata")
    if not (ROOT / "node_modules/.bin/wrangler").is_file():
        raise ValueError("Locked Wrangler installation missing")
    # Do not let inherited Cloudflare, GitHub or unrelated app credentials,
    # environment config flags, or npm commands cross the boundary.
    child_env = clean_env(env) | {
        "CI": "true",
        "WRANGLER_SEND_METRICS": "false",
        "CLOUDFLARE_API_TOKEN": token,
        "CLOUDFLARE_ACCOUNT_ID": account_id,
    }
    verify(sha)
    run([sys.executable, str(ROOT / "scripts/d1_migrate.py"), "preview", "--apply"],
        cwd=ROOT, env=child_env, check=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=["preflight", "apply"])
    args = parser.parse_args()
    try:
        gate(args.phase, os.environ)
    except (ValueError, KeyError, TypeError, OSError, URLError, subprocess.CalledProcessError) as exc:
        # Exceptions from untrusted networks/child processes can contain details
        # unsuitable for logs; never print token, URLs with credentials, or body.
        if isinstance(exc, ValueError) and not isinstance(exc, json.JSONDecodeError):
            print(f"Preview gate stopped: {exc}", file=sys.stderr)
        else:
            print(f"Preview gate stopped ({type(exc).__name__}); inspect authorized run", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
