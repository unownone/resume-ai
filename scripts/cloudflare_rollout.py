"""Explicitly enabled Cloudflare-owned rollout; no credential in GitHub Actions."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import time
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
REPO = "https://github.com/unownone/resume-ai.git"
VERIFY = "https://api.github.com/repos/unownone/resume-ai/actions/workflows/verify.yml/runs"


def run(*args, capture=False, remote=False):
    env = dict(os.environ, WRANGLER_SEND_METRICS="false")
    if not remote:
        for name in ("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_API_KEY", "CLOUDFLARE_EMAIL", "CLOUDFLARE_ACCOUNT_ID"):
            env.pop(name, None)
    result = subprocess.run(args, cwd=ROOT, env=env, check=True, text=True,
                            stdout=subprocess.PIPE if capture else None)
    return result.stdout.strip() if capture else None


def require(value, message):
    if not value:
        raise ValueError(message)


def approved_sha(target, env):
    if target == "production":
        require(env.get("WORKERS_CI") == "1" and env.get("WORKERS_CI_BRANCH") == "main",
                "Production rollout requires Cloudflare Workers Builds on main")
        require(env.get("WORKERS_CI_BUILD_UUID"), "Missing Workers Builds identity")
        require(env.get("RESUME_CF_MANAGED_DEPLOY_ENABLED") == "true",
                "Production rollout is disabled")
        require(env.get("RESUME_CF_SINGLE_BUILD_VERIFIED") == "true",
                "Owner must verify account-wide one-build serialization and retire other writers")
        sha = env.get("WORKERS_CI_COMMIT_SHA", "")
    else:
        require(not env.get("WORKERS_CI"), "Preview migration must not run inside any automatic build")
        require(env.get("RESUME_CF_PREVIEW_MIGRATIONS_ENABLED") == "true",
                "Preview migration requires separate owner approval")
        sha = env.get("RESUME_CF_PREVIEW_EXACT_SHA", "")
    require(re.fullmatch(r"[0-9a-f]{64}", sha), "Exact SHA-256 revision required")
    return sha


def assert_current_main(sha):
    require(run("git", "rev-parse", "HEAD", capture=True) == sha, "Checkout differs from approved SHA")
    require(not run("git", "status", "--porcelain", "--untracked-files=no", capture=True),
            "Tracked checkout is dirty")
    require(run("git", "ls-remote", REPO, "refs/heads/main", capture=True).split()
            == [sha, "refs/heads/main"], "Approved commit is no longer current main")


def exact_ci_run(sha):
    query = urllib.parse.urlencode({"branch": "main", "event": "push", "head_sha": sha, "per_page": 20})
    req = urllib.request.Request(VERIFY + "?" + query, headers={
        "Accept": "application/vnd.github+json", "User-Agent": "resume-ai-cloudflare-rollout",
    })
    with urllib.request.urlopen(req, timeout=15) as response:
        runs = json.load(response)["workflow_runs"]
    candidates = [r for r in runs if r["head_sha"] == sha and r["head_branch"] == "main"
                  and r["event"] == "push" and r["name"] == "Verify resume-ai"
                  and r["head_repository"]["full_name"] == "unownone/resume-ai"]
    return max(candidates, key=lambda r: (r["created_at"], r["id"]), default=None)


def verify_ci(sha, *, wait_seconds=0):
    deadline = time.monotonic() + wait_seconds
    while True:
        latest = exact_ci_run(sha)
        if latest and latest["status"] == "completed":
            require(latest["conclusion"] == "success", "Latest exact main push verification failed")
            print(f"Verified main push CI run {latest['id']} for {sha}", flush=True)
            return
        remaining = deadline - time.monotonic()
        require(remaining > 0, "Exact main push verification pending; rerun after Verify resume-ai succeeds")
        print("Waiting for exact main push verification", flush=True)
        time.sleep(min(20, remaining))
        # Abort a superseded build while waiting; never migrate an older SHA.
        assert_current_main(sha)


def rollout(target, env):
    sha = approved_sha(target, env)
    # Explicit CLI credentials: never fall back to a broader auth session in CI.
    require(env.get("CLOUDFLARE_API_TOKEN") and env.get("CLOUDFLARE_ACCOUNT_ID"),
            "Cloudflare-only deployment credential or account ID missing")
    assert_current_main(sha)
    verify_ci(sha, wait_seconds=360 if target == "production" else 0)
    run("npm", "ci")
    run("python3", "-m", "unittest", "discover", "-s", "scripts", "-p", "test_d1_migrate.py")
    run("python3", "scripts/d1_migrate.py", target)
    if target == "production":
        run("npm", "run", "build")
    assert_current_main(sha)
    verify_ci(sha)
    run("python3", "scripts/d1_migrate.py", target, "--apply", remote=True)
    if target == "production":
        assert_current_main(sha)
        verify_ci(sha)
        run("node_modules/.bin/wrangler", "deploy", remote=True)
    print(f"{target}: guarded rollout complete", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("target", choices=["preview", "production"])
    rollout(parser.parse_args().target, os.environ)


if __name__ == "__main__":
    main()
