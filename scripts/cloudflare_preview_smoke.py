"""Run synthetic-only live HTTP smoke against an upstream-verified immutable Preview.

Requires owner-provisioned dedicated Google/Firebase staging account refresh token
and Cloudflare Access service credentials. No grant creation, AI, or production writes.
The release caller must verify actual deployment metadata (D1 UUID, Firebase project,
immutable URL and exact SHA) before invoking; URL shape alone is not proof.
"""
import argparse
import base64
import json
import hashlib
import os
from pathlib import Path
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request

STAGING = "jobos-staging"
FIREBASE = json.loads((Path(__file__).resolve().parents[1] / "web/firebase-staging.json").read_text())
SECRETS = (
    "RESUME_SMOKE_FIREBASE_REFRESH_TOKEN", "RESUME_SMOKE_FIREBASE_UID",
    "RESUME_SMOKE_CF_ACCESS_CLIENT_ID", "RESUME_SMOKE_CF_ACCESS_CLIENT_SECRET",
)


class SmokeError(RuntimeError):
    pass


def require(value, message):
    if not value:
        raise SmokeError(message)


def validate_target(url, sha):
    u = urllib.parse.urlsplit(url)
    # Cloudflare's deployment-specific custom hostname only, never mutable
    # alias, production host, redirect, arbitrary host, or URL parameters.
    require(u.scheme == "https" and u.netloc == u.hostname
            and bool(re.fullmatch(r"[0-9a-f]{8}(?:-release-gate)?\.resumes-preview\.ikr\.one", u.hostname or ""))
            and u.path in ("", "/") and not u.query and not u.fragment,
            "Expected exact immutable release Preview origin")
    require(re.fullmatch(r"[0-9a-f]{64}", sha), "Expected exact SHA-256 commit")
    return f"https://{u.hostname}"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(url, headers=None, body=None, *, kind="json", method=None):
    opener = urllib.request.build_opener(NoRedirect())
    req = urllib.request.Request(url, headers=headers or {}, data=body, method=method)
    try:
        with opener.open(req, timeout=25) as resp:
            require(resp.status == 200, "Unexpected HTTP status")
            raw = resp.read(4 * 1024 * 1024 + 1)
            require(len(raw) <= 4 * 1024 * 1024, "Response too large")
            if kind == "html":
                require("text/html" in resp.headers.get("Content-Type", ""), "Expected HTML")
                return raw.decode("utf-8")
            return json.loads(raw)
    except (urllib.error.URLError, TimeoutError, ValueError):
        # Never echo response body, URI containing token, or exception repr.
        raise SmokeError("Network, auth, response, or redirect failure") from None


def refresh_token(env):
    response = request(
        "https://securetoken.googleapis.com/v1/token?" +
        urllib.parse.urlencode({"key": FIREBASE["apiKey"]}),
        {"Content-Type": "application/x-www-form-urlencoded"},
        urllib.parse.urlencode({"grant_type": "refresh_token",
                                "refresh_token": env[SECRETS[0]]}).encode(),
    )
    token = response.get("id_token", "")
    require(response.get("user_id") == env[SECRETS[1]], "Unexpected refresh UID")
    # Local claims check is a preflight, not signature verification; actual
    # worker verifies Firebase's RS256 signature, audience and provider.
    try:
        payload = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    except (ValueError, IndexError):
        raise SmokeError("Invalid Firebase token") from None
    require(claims.get("aud") == STAGING and claims.get("iss") == f"https://securetoken.google.com/{STAGING}"
            and claims.get("sub") == env[SECRETS[1]]
            and claims.get("firebase", {}).get("sign_in_provider") == "google.com"
            and claims.get("exp", 0) > time.time() + 120,
            "Token is not the approved staging Google identity")
    require(not response.get("refresh_token") or response["refresh_token"] == env[SECRETS[0]],
            "Firebase refresh token rotated; renew the build secret securely")
    return token


def safe_workspace(ws):
    require(isinstance(ws, dict) and all(ws.get(k) == [] for k in ("facts", "drafts", "requests"))
            and ws.get("edges", []) == [], "Synthetic account not empty; stop without mutation")
    require(len(ws.get("folders", [])) == 1 and ws["folders"][0].get("id") == "inbox",
            "Unexpected synthetic workspace")


def find_one(items, predicate, msg):
    matches = [x for x in items if predicate(x)]
    require(len(matches) == 1, msg)
    return matches[0]


def walk(nodes):
    for node in nodes:
        yield node
        yield from walk(node.get("children") or [])


def smoke(api, page, uid):
    require(api("account_identity", {}).get("subject") == uid, "Server identity mismatch")
    ws = api("workspace", {})
    safe_workspace(ws)
    page("/knowledge")
    marker = "kgsmoke" + secrets.token_hex(8)
    roles = marker + " Fictional release-test role at Example Labs"
    metric = marker + " Fictional throughput improved 40 percent"
    draft_name = marker + " Derived synthetic resume"
    created = False
    try:
        created = True  # cleanup even if the response is lost after first write
        ws = api("fact_save", {"category": "Roles", "text": roles, "status": "verified", "tags": [marker]})
        role = find_one(ws["facts"], lambda f: f["text"] == roles, "Role creation mismatch")
        ws = api("fact_save", {"category": "Metrics", "text": metric, "status": "verified", "tags": [marker]})
        fact = find_one(ws["facts"], lambda f: f["text"] == metric, "Metric creation mismatch")
        ws = api("edge_save", {"from": fact["id"], "to": role["id"], "type": "part_of"})
        find_one(ws["edges"], lambda e: e["from"] == fact["id"] and e["to"] == role["id"]
                 and e["type"] == "part_of", "Edge not persisted")
        hits = api("knowledge_search", {"query": "throughput", "tag": marker})
        require(hits.get("total") == 1 and hits["results"][0]["id"] == fact["id"], "Search mismatch")
        match = api("knowledge_match", {"text": metric, "useAi": False})
        require(match.get("tier") == "deterministic", "Unexpected classifier tier")
        ws = api("resume_derive", {"folderId": "inbox", "name": draft_name,
                                 "factIds": [role["id"], fact["id"]]})
        draft = find_one(ws["drafts"], lambda d: d["name"] == draft_name, "Derivation missing")
        require(not draft.get("slug"), "Unexpected public draft")
        require(any(g.get("factId") == fact["id"] for n in walk(draft["children"])
                    for g in n.get("grounding", [])), "Derived grounding missing")
        page("/resumes/" + urllib.parse.quote(draft["id"], safe=""))
        summary = api("resume_extract_facts", {"id": draft["id"], "revision": draft["revision"]})
        require(summary.get("createdCount") == 0, "Unexpected new facts from already-grounded draft")
        graph = api("knowledge_graph", {})
        require(len(graph.get("backlinksByFact", {}).get(fact["id"], [])) >= 1, "Editor grounding backlink missing")
    finally:
        if created:
            # Only delete this run's exact marker. If another user or previous run
            # has data, never delete it; final clean-workspace check fails closed.
            ws = api("workspace", {})
            for d in ws.get("drafts", []):
                if d.get("name") == draft_name and not d.get("slug"):
                    api("remove", {"collection": "drafts", "id": d["id"]})
            ws = api("workspace", {})
            for f in ws.get("facts", []):
                if f.get("text") in (roles, metric) and marker in f.get("tags", []):
                    api("remove", {"collection": "facts", "id": f["id"]})
            safe_workspace(api("workspace", {}))


MCP_CALLBACK = "http://127.0.0.1:43892/callback"
MCP_CLIENT_NAME = "Resume AI release-gate smoke"


def mcp_smoke(send, web_api, page, uid, client_id, origin):
    require(re.fullmatch(r"[0-9a-f-]{36}", client_id), "Unexpected pre-registered OAuth client ID")
    resource = origin + "/mcp"
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    state = secrets.token_urlsafe(24)
    query = urllib.parse.urlencode({"client_id": client_id, "redirect_uri": MCP_CALLBACK,
                                    "resource": resource, "scope": "read write",
                                    "response_type": "code", "code_challenge_method": "S256",
                                    "code_challenge": challenge, "state": state})
    consent = send("/oauth/consent?" + query, auth="web")
    require(consent.get("client_name") == MCP_CLIENT_NAME and consent.get("redirect_uri") == MCP_CALLBACK
            and consent.get("scope") == "read write" and consent.get("resource") == resource,
            "OAuth consent scope or registered client mismatch")
    require(send("/api/grants", auth="web").get("grants") == [], "Existing grants on synthetic account")
    try:
        result = send("/oauth/authorize?" + query, auth="web", data={"decision": "allow"})
        callback = urllib.parse.urlsplit(result.get("redirect_uri", ""))
        parsed = urllib.parse.parse_qs(callback.query)
        require(urllib.parse.urlunsplit((callback.scheme, callback.netloc, callback.path, "", "")) == MCP_CALLBACK
                and not callback.fragment and parsed.get("state") == [state]
                and parsed.get("iss") == [origin] and len(parsed.get("code", [])) == 1,
                "Unexpected OAuth callback")
        token_data = send("/oauth/token", form={"grant_type": "authorization_code",
                          "code": parsed["code"][0], "client_id": client_id,
                          "resource": resource, "redirect_uri": MCP_CALLBACK,
                          "code_verifier": verifier})
        token = token_data.get("access_token", "")
        require(re.fullmatch(r"[\w-]{43}", token) and token_data.get("scope") == "read write"
                and not token_data.get("refresh_token") and token_data.get("token_type") == "Bearer",
                "Unexpected OAuth token scope or persistent refresh grant")

        def rpc(method, params=None):
            result = send("/mcp", auth=token, data={"jsonrpc": "2.0", "id": 1,
                          "method": method, "params": params or {}})
            require(not result.get("error") and not result.get("result", {}).get("isError"), "MCP call failed")
            return result["result"]

        def api(name, args):
            return json.loads(rpc("tools/call", {"name": name, "arguments": args})["content"][0]["text"])

        names = {item["name"] for item in rpc("tools/list")["tools"]}
        require({"knowledge_graph", "knowledge_search", "fact_save", "edge_save", "resume_derive",
                 "resume_extract_facts"} <= names and "review_start" not in names and "publish" not in names,
                "MCP tool scope mismatch")
        smoke(api, page, uid)
        # The web surface must see the same synthetic account and cleanup.
        safe_workspace(web_api("workspace", {}))
    finally:
        # A lost token response still leaves a grant visible to its owner.
        # Only revoke the sole new grant of this dedicated client, exact
        # immutable resource and synthetic UID; never touch unrelated grants.
        grants = send("/api/grants", auth="web").get("grants")
        require(isinstance(grants, list) and len(grants) <= 1, "Unexpected grants; manual cleanup required")
        for grant in grants:
            require(grant.get("client_name") == MCP_CLIENT_NAME and grant.get("scope") == "read write",
                    "Unexpected grant; manual cleanup required")
            result = send("/api/grants?" + urllib.parse.urlencode({"id": grant["id"]}),
                          auth="web", method="DELETE")
            require(result.get("revoked") is True, "Grant cleanup failed")
        require(send("/api/grants", auth="web").get("grants") == [], "OAuth grant remains active")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--url", required=True)
    p.add_argument("--sha", required=True)
    args = p.parse_args()
    origin = validate_target(args.url, args.sha)
    env = os.environ
    require(all(env.get(key) for key in SECRETS), "Missing owner-provisioned synthetic Preview credentials")
    require(env.get("RESUME_SMOKE_MCP_CONSENT_ENABLED") == "true" and env.get("RESUME_SMOKE_MCP_CLIENT_ID"),
            "Missing owner-approved recurring synthetic MCP consent or registered client")
    access = {"CF-Access-Client-Id": env[SECRETS[2]], "CF-Access-Client-Secret": env[SECRETS[3]]}
    config = request(origin + "/api/auth-config", access)
    require(config.get("projectId") == STAGING and config.get("apiKey") == FIREBASE["apiKey"],
            "Unexpected deployed Firebase project")
    auth = {**access, "Authorization": "Bearer " + refresh_token(env), "Origin": origin,
            "Content-Type": "application/json"}

    def api(name, args):
        return request(origin + "/api/" + name, auth, json.dumps(args).encode())

    def page(path):
        raw = request(origin + path, access, kind="html")
        require("Resume AI" in raw and ("<html" in raw.lower() or "<!doctype html" in raw.lower()),
                "Unexpected app shell")
        return raw

    def send(path, *, auth=None, data=None, form=None, method=None):
        headers = {**access, "Origin": origin, "Accept": "application/json, text/event-stream"}
        if auth == "web":
            headers["Authorization"] = auth_headers["Authorization"]
        elif auth:
            headers["Authorization"] = "Bearer " + auth
        body = None
        if data is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(data).encode()
        if form is not None:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
            body = urllib.parse.urlencode(form).encode()
        return request(origin + path, headers, body, method=method)

    auth_headers = auth
    smoke(api, page, env[SECRETS[1]])
    mcp_smoke(send, api, page, env[SECRETS[1]], env["RESUME_SMOKE_MCP_CLIENT_ID"], origin)
    print("Live synthetic Preview API smoke passed; known fixture removed. "
          "Knowledge/editor route shells, factual operations and grounding verified; "
          "real scope-limited MCP OAuth transport verified; live browser interactions are not verified by this gate.", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Do not emit arbitrary response data or secrets from exception objects.
        raise SystemExit(str(error) if isinstance(error, SmokeError) else "Preview smoke failed") from None
