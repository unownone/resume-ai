"""Read-only Cloudflare Builds drift planner. Never stores, echoes or applies credentials."""
import argparse
import json
import os
from pathlib import Path
import re
import sys
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.cloudflare.com/client/v4"


class PlanError(Exception):
    pass


def require(test, msg):
    if not test:
        raise PlanError(msg)


def hexid(value):
    return isinstance(value, str) and bool(re.fullmatch("[a-f0-9]{32}", value))


def tokenid(value):
    try:
        return isinstance(value, str) and str(uuid.UUID(value)) == value
    except ValueError:
        return False


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise PlanError("Redirect rejected")


def get(path, token):
    require(path.startswith("/accounts/"), "Unexpected API path")
    req = urllib.request.Request(API + path, headers={
        "Authorization": "Bearer " + token, "Accept": "application/json"
    }, method="GET")
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=20) as response:
            result = json.load(response)
        require(result.get("success") is True, "Cloudflare returned unsuccessful response")
        return result
    except PlanError:
        raise
    except Exception:
        # API responses or exception URLs may contain configuration or private metadata.
        raise PlanError("Cloudflare GET unavailable or malformed response") from None


def complete_list(path, token):
    result = get(path, token)
    rows = result.get("result")
    require(isinstance(rows, list), "Expected complete list")
    meta = result.get("result_info") or {}
    # Do not claim completeness for paginated results; an operator can collect all
    # pages privately or supply a complete snapshot. No guessed cursors.
    require(meta.get("total_pages", 1) <= 1 and meta.get("page", 1) == 1
            and meta.get("total_count", len(rows)) == len(rows)
            and meta.get("count", len(rows)) == len(rows), "List incomplete; collect complete snapshot")
    return rows


def read_live(account, token, spec):
    require(account == spec["account_id"] and hexid(account) and token, "Missing read-only credential or wrong Cloudflare account")
    root = "/accounts/" + account
    workers = complete_list(root + "/workers/scripts", token)
    matches = [w for w in workers if w.get("id") == spec["worker"]]
    require(len(matches) == 1 and hexid(matches[0].get("tag")), "Exact Worker tag not found")
    worker = matches[0]
    path = root + "/builds/workers/" + worker["tag"]
    config = get(path, token)["result"]
    rows = complete_list(path + "/previews", token)
    ids = [row.get("preview_id") for row in rows]
    require(all(hexid(i) for i in ids) and len(ids) == len(set(ids)), "Invalid or duplicate preview IDs")
    previews = []
    for preview_id in ids:
        item = get(path + "/previews/" + preview_id, token)["result"]
        require(item.get("preview_id") == preview_id, "Preview identity mismatch")
        previews.append(item)
    return {"account_id": account, "worker": {"id": worker["id"], "tag": worker["tag"]},
            "config": config, "previews": previews}


def variables(settings):
    values = settings.get("environment_variables")
    require(isinstance(values, dict), "Missing build variable metadata")
    require(all(isinstance(k, str) and isinstance(v, dict) and type(v.get("is_secret")) is bool
                for k, v in values.items()), "Malformed build variable metadata")
    return values


def plan(snapshot, spec, production=False):
    require(snapshot.get("account_id") == spec["account_id"], "Wrong Cloudflare account")
    worker = snapshot.get("worker", {})
    config = snapshot.get("config", {})
    require(worker.get("id") == spec["worker"] and hexid(worker.get("tag"))
            and config.get("script_tag") == worker["tag"], "Wrong or unverified Worker identity")
    require(all(config.get("git_repository", {}).get(k) == v
                for k, v in spec["repository"].items()), "Git repository identity differs; no plan generated")
    prod = config.get("production_settings")
    preview = config.get("previews_base_config")
    require(isinstance(prod, dict) and isinstance(preview, dict), "Build settings missing")
    require(type(config.get("previews_enabled")) is bool, "Preview mode unknown")
    require(isinstance(snapshot.get("previews"), list), "Existing preview inventory missing")
    ptoken, btoken = prod.get("build_token_uuid"), preview.get("build_token_uuid")
    require(tokenid(ptoken) and tokenid(btoken), "Build token identities not available")
    differences = []
    manual = [
        "Verify Free account plan and exclusive one-build serialization; no out-of-band D1 writers.",
        "Verify actual selected production token scope in Cloudflare; never expose it to ordinary PR builds.",
        "Verify selected ordinary branch build token cannot write D1 or access production resources. Distinct UUIDs alone do not prove this.",
        "Verify existing named preview D1 and Firebase staging bindings, Cloudflare Access policy, and synthetic-account-only scope.",
        "Confirm old GitHub remote deployment path is retired before cutover.",
        "No settings are applied. Owner must preserve secrets and separately approve activation."
    ]
    def check_settings(label, settings, wanted):
        for key, value in wanted.items():
            if settings.get(key) != value:
                differences.append({"target": label, "field": key, "desired": value})
    def check_branch(label, settings):
        check_settings(label, settings, spec["previews_base_config"])
        t = settings.get("build_token_uuid")
        require(tokenid(t), "Preview build token identity missing")
        if t == ptoken or t != btoken:
            differences.append({"target": label, "field": "build_token_uuid",
                                "action": "Select verified isolated ordinary-preview token"})
        unexpected = [k for k, v in variables(settings).items()
                      if v["is_secret"] or k not in spec["preview_allowed_variables"]]
        if unexpected:
            # Names/values may contain sensitive strings. Emit only count.
            differences.append({"target": label, "field": "environment_variables",
                                "action": "Owner review/remove unexpected or secret build variables",
                                "count": len(unexpected)})
    check_settings("production", prod, spec["production_settings"])
    check_branch("preview base", preview)
    if not config["previews_enabled"]:
        differences.append({"target":"worker", "field":"previews_enabled",
                            "action":"Owner enable only after ordinary-preview token is isolated"})
    seen = set()
    for item in snapshot["previews"]:
        pid = item.get("preview_id")
        require(hexid(pid) and pid not in seen, "Duplicate or invalid preview inventory")
        seen.add(pid)
        settings = item.get("settings")
        require(isinstance(settings, dict), "Existing preview settings missing")
        # Report a safe local ordinal, not uncontrolled branch text.
        check_branch("existing preview #" + str(len(seen)), settings)
    env = variables(prod)
    flags = {**spec["production_flags"]}
    if production:
        flags["RESUME_CF_MANAGED_DEPLOY_ENABLED"] = "true"
    for name, value in flags.items():
        if env.get(name, {}).get("is_secret") is not False or env[name].get("value") != value:
            differences.append({"target": "production", "field": name,
                                "desired": value, "action": "Owner set after prerequisites"})
    for name in spec["production_secret_names"]:
        if env.get(name, {}).get("is_secret") is not True:
            differences.append({"target":"production", "field":name,
                                "action":"Provision as production-build secret; never output value"})
    for name in spec["production_variable_names"]:
        value = env.get(name, {})
        identifier_ok = value.get("is_secret") is False and isinstance(value.get("value"), str) and bool(value["value"])
        if name == "CLOUDFLARE_ACCOUNT_ID":
            identifier_ok = identifier_ok and hexid(value["value"]) and value["value"] == snapshot.get("account_id")
        if not identifier_ok:
            differences.append({"target":"production", "field":name,
                                "action":"Owner provide and verify exact nonsecret identifier"})
    return {"status":"DRIFT_FOUND_REVIEW_REQUIRED" if differences else "CONFIG_MATCHES_REVIEW_REQUIRED", "read_only":True,
            "phase":"production-approved-only" if production else "preview-only",
            "existing_previews_inspected":len(seen), "drift": differences,
            "required_manual_checks":manual}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--snapshot", type=Path, help="Private complete snapshot collected by operator")
    group.add_argument("--live", action="store_true", help="GET only; uses dedicated READ token")
    parser.add_argument("--production-plan", action="store_true",
                        help="Show production phase desired flags; not authorization")
    args = parser.parse_args()
    try:
        spec = json.loads((ROOT / "config/cloudflare-builds-release.json").read_text())
        snapshot = (read_live(os.environ.get("CLOUDFLARE_ACCOUNT_ID"),
                              os.environ.get("RESUME_CF_CONFIG_READ_TOKEN"), spec)
                    if args.live else json.loads(args.snapshot.read_text()))
        print(json.dumps(plan(snapshot, spec, args.production_plan), indent=2))
        return 2  # Always manual review; not a production deployment gate or approval.
    except PlanError as error:
        print("BLOCKED: " + str(error), file=sys.stderr)
    except Exception:
        print("BLOCKED: invalid snapshot or configuration", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
