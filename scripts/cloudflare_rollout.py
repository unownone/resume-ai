"""Explicitly enabled Cloudflare-owned rollout; no credential in GitHub Actions."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
REPO = "https://github.com/unownone/resume-ai.git"
VERIFY = "https://api.github.com/repos/unownone/resume-ai/actions/workflows/verify.yml/runs"
ACCOUNT = "a54168b3a7ea327376ff06d24b204c00"
WORKER = "resume-v2"
PREVIEW = "release-gate"
PREVIEW_D1 = "6defa5f4-1ab4-43ff-94e6-467c2c951cf6"
SMOKE_KEYS = ("RESUME_SMOKE_FIREBASE_REFRESH_TOKEN", "RESUME_SMOKE_FIREBASE_UID",
              "RESUME_SMOKE_CF_ACCESS_CLIENT_ID", "RESUME_SMOKE_CF_ACCESS_CLIENT_SECRET",
              "RESUME_SMOKE_MCP_CONSENT_ENABLED", "RESUME_SMOKE_MCP_CLIENT_ID")



def run(*args, capture=False, remote=False, smoke=False):
    env = dict(os.environ, WRANGLER_SEND_METRICS="false")
    if smoke:
        env = {k: v for k, v in env.items() if k in SMOKE_KEYS or k in ("PATH", "LANG", "LC_ALL", "SSL_CERT_FILE", "SSL_CERT_DIR")}
    for k in list(env):
        if k.startswith("RESUME_SMOKE_") and not smoke:
            env.pop(k)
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
    require(target == "release", "Use the guarded release command")
    require(env.get("WORKERS_CI") == "1" and env.get("WORKERS_CI_BRANCH") == "main",
            "Release requires Cloudflare Workers Builds on trusted main")
    require(env.get("WORKERS_CI_BUILD_UUID"), "Missing Workers Builds identity")
    require(env.get("RESUME_CF_PREVIEW_MIGRATIONS_ENABLED") == "true",
            "Preview release gate is disabled")
    require(env.get("RESUME_CF_SINGLE_BUILD_VERIFIED") == "true",
            "Owner must verify account-wide one-build serialization and retire other writers")
    require(env.get("RESUME_CF_MANAGED_DEPLOY_ENABLED", "false") in ("true", "false"),
            "Invalid production enable flag")
    sha = env.get("WORKERS_CI_COMMIT_SHA", "")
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


def verify_preview_source():
    # Wrangler's --ignore-base-config avoids inherited dashboard bindings.
    # Refuse additions to the exact staging resource set before dispatching.
    config = json.loads(re.sub(r",\s*([}\]])", r"\1", (ROOT / "wrangler.jsonc").read_text()))
    require(config.get("name") == WORKER, "Unexpected Worker")
    require(config.get("previews") == {
        "vars": {"FIREBASE_PROJECT": "jobos-staging"},
        "d1_databases": [{"binding": "DB", "database_name": "resume-ai-preview",
                          "database_id": PREVIEW_D1}],
    }, "Unexpected or unsafe release preview configuration")
    require(config.get("assets", {}).get("binding") == "ASSETS", "Unexpected asset binding")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def cloudflare_get(path, env, *, absent_codes=()):
    endpoint = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/workers/workers/{WORKER}"
    if path:
        endpoint += "/previews/" + path
    request = urllib.request.Request(
        endpoint,
        headers={"Authorization": "Bearer " + env["CLOUDFLARE_API_TOKEN"],
                 "Accept": "application/json"},
    )
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=20) as response:
            body = json.load(response)
    except urllib.error.HTTPError as error:
        if error.code == 404 and absent_codes:
            body = json.load(error)
            if any(e.get("code") in absent_codes for e in body.get("errors", [])):
                return None
        raise
    require(body.get("success") is True and isinstance(body.get("result"), dict),
            "Cloudflare preview metadata unavailable")
    return body["result"]


def verify_preview_bindings(data):
    bindings = data.get("env")
    require(isinstance(bindings, dict) and set(bindings) == {"DB", "FIREBASE_PROJECT", "ASSETS"},
            "Unexpected preview bindings or inherited secrets")
    require(bindings["DB"].get("type") == "d1" and
            bindings["DB"].get("database_id") == PREVIEW_D1, "Preview D1 binding mismatch")
    require(bindings["FIREBASE_PROJECT"] == {"type": "plain_text", "text": "jobos-staging"},
            "Preview authentication project mismatch")
    require(bindings["ASSETS"].get("type") == "assets", "Preview asset binding mismatch")


def check_existing_preview(env):
    worker = cloudflare_get("", env)
    require(worker.get("name") == WORKER, "Existing parent Worker not verified")
    # Wrangler can inherit secrets from an existing named preview even with
    # base-config inheritance disabled. Never deploy into an unexpected one.
    old = cloudflare_get(PREVIEW, env, absent_codes=(10025,))
    if old is not None:
        require(old.get("name") == PREVIEW and old.get("slug") == PREVIEW,
                "Unexpected preexisting release preview")
        old_id = old.get("id")
        require(isinstance(old_id, str) and re.fullmatch(r"[0-9a-f-]{32,36}", old_id),
                "Unexpected preview ID")
        prior = cloudflare_get(f"{old_id}/deployments/latest", env, absent_codes=(10222,))
        if prior is not None:
            verify_preview_bindings(prior)


def immutable_preview_url(result, deployment):
    require(result.get("type") == "preview" and result.get("version") == 1 and
            result.get("worker_name") == WORKER and result.get("preview_name") == PREVIEW and
            result.get("preview_slug") == PREVIEW, "Unexpected Wrangler preview result")
    for key in ("preview_id", "deployment_id"):
        require(isinstance(result.get(key), str) and re.fullmatch(r"[0-9a-f-]{32,36}", result[key]),
                "Missing or malformed preview/deployment ID")
    require(deployment.get("id") == result["deployment_id"], "Preview deployment ID mismatch")
    urls = result.get("deployment_urls")
    require(isinstance(urls, list), "Missing immutable deployment URL")
    # Select only the protected custom domain and require independent API
    # readback of that unique deployment URL, never the mutable branch alias.
    immutable = [u for u in urls if isinstance(u, str) and
                 re.fullmatch(r"https://[a-f0-9]{8}(-release-gate)?\.resumes-preview\.ikr\.one/?", u)]
    require(len(immutable) == 1 and immutable[0] in deployment.get("urls", []) and
            immutable[0] not in result.get("preview_urls", []), "Immutable preview URL not proven")
    return immutable[0]


def deploy_preview(sha, env):
    data = json.loads(run("node_modules/.bin/wrangler", "preview", "--name", PREVIEW,
                          "--ignore-base-config", "--json", "--tag", sha,
                          "--message", f"Release gate {sha}", capture=True, remote=True))
    for key in ("preview_id", "deployment_id"):
        require(isinstance(data.get(key), str) and re.fullmatch(r"[0-9a-f-]{32,36}", data[key]),
                "Malformed preview deployment identifier")
    deployed = cloudflare_get(f"{data['preview_id']}/deployments/{data['deployment_id']}", env)
    verify_preview_bindings(deployed)
    require(deployed.get("annotations", {}).get("workers/tag") == sha,
            "Preview deployment revision annotation mismatch")
    return immutable_preview_url(data, deployed)


def rollout(target, env):
    sha = approved_sha(target, env)
    production = env.get("RESUME_CF_MANAGED_DEPLOY_ENABLED") == "true"
    require(env.get("CLOUDFLARE_API_TOKEN") and env.get("CLOUDFLARE_ACCOUNT_ID") == ACCOUNT,
            "Cloudflare-only deployment credential or pinned account missing")
    require(all(env.get(k) for k in SMOKE_KEYS), "Synthetic smoke credentials missing")
    require(env.get("RESUME_SMOKE_MCP_CONSENT_ENABLED") == "true" and
            re.fullmatch(r"[0-9a-f-]{36}", env["RESUME_SMOKE_MCP_CLIENT_ID"]),
            "Owner-approved synthetic MCP consent or registered client missing")
    assert_current_main(sha)
    verify_ci(sha, wait_seconds=720)
    verify_preview_source()
    run("npm", "ci")
    run("python3", "-m", "unittest", "discover", "-s", "scripts", "-p", "test_d1_migrate.py")
    for database in ("preview", "production"):
        run("python3", "scripts/d1_migrate.py", database)
    run("npm", "run", "build")
    assert_current_main(sha)
    verify_ci(sha)
    check_existing_preview(env)
    run("python3", "scripts/d1_migrate.py", "preview", "--apply", remote=True)
    assert_current_main(sha)
    verify_ci(sha)
    url = deploy_preview(sha, env)
    run("python3", "scripts/cloudflare_preview_smoke.py", "--url", url, "--sha", sha, smoke=True)
    print(f"Preview schema and protected immutable deployment verified for {sha}", flush=True)
    if production:
        assert_current_main(sha)
        verify_ci(sha)
        run("python3", "scripts/d1_migrate.py", "production", "--apply", remote=True)
        assert_current_main(sha)
        verify_ci(sha)
        run("node_modules/.bin/wrangler", "deploy", remote=True)
    else:
        print("Preview-only: no production database write or Worker deployment", flush=True)
    print("Guarded release complete", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("target", choices=["release"])
    rollout(parser.parse_args().target, os.environ)


if __name__ == "__main__":
    main()
