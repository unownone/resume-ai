"""Guarded native Wrangler migration and schema-only verification. No secrets read or printed."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import subprocess

ROOT = Path(__file__).resolve().parents[1]
PINNED = {
    "0001_base.sql": "377b441adf85b1fcd968f4e1f2cd01c5c3dc99dd8702ff29e301a6a878ea5843",
    "0002_review_ledger.sql": "011a51cd4cfed2d1309d32ba5907251a4e6aaf9ab1e82aa8e1c0d4b2b3e9cfe0",
    "0003_review_usage.sql": "8d34bf3e49f8debc3992decd8fc1de7bbfb1603795d78b6b76e7f4d8041f1570",
    "0004_review_guest_trials.sql": "3c8e4af332301c7fc4f446a403d0705030d0b6295063ab4d985c015cb1cb2974",
    "0005_review_job_progress.sql": "6ee3d0062c0995795ec8a72fbcea73202ac8a9feebf2accd2da80bea83ad182c",
    "0006_local_review_results.sql": "6ae8b00f26a833e1b50b1fb4fc862c39b8dcb8c9bfd9ba82d5cf504cf7de8360",
    "0007_review_feedback_events.sql": "3ae56052f3aa1e87831d3759f0eb2eb4b6615d63120e207642f80ca8381395c5",
    "0008_review_tags.sql": "dc8855fa5ba5d4d4ef480ca3ef1ea818fd90572a93b3948ed17ee78854538de0",
}
TARGETS = {
    "production": ("resume-ai", "ac275433-1bcc-4c49-b87a-ca4b64ac87c8"),
    "preview": ("resume-ai-preview", "6defa5f4-1ab4-43ff-94e6-467c2c951cf6"),
}
QUERY = "SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'"
TOKEN = re.compile(r"'(?:''|[^'])*'|\"(?:\"\"|[^\"])*\"|--[^\n]*|/\*.*?\*/|[A-Za-z_][A-Za-z_0-9]*|\d+|[^\s]", re.S)


def normalize(sql):
    return tuple(t if t.startswith(("'", '"')) else t.lower() for t in TOKEN.findall(sql)
                 if not t.startswith(("--", "/*")) and t != ";")


def statements(sql):
    buf = ""
    for c in sql:
        buf += c
        if c == ";" and sqlite3.complete_statement(buf):
            yield buf
            buf = ""
    if normalize(buf):
        raise ValueError("Incomplete migration statement")


def verify_new(sql):
    # New migrations are idempotent additions only. Complex changes, backfills,
    # trigger creation and ALTERs need a reviewed operator migration, not auto-deploy.
    parsed = list(statements(sql))
    if not parsed:
        raise ValueError("Empty automated migration")
    for statement in parsed:
        tokens = normalize(statement)
        identifiers = {t.strip(chr(34) + chr(39) + chr(96) + '[]').lower() for t in tokens}
        if identifiers & {"review_calibration_runs", "d1_migrations"}:
            raise ValueError("Reserved schema object")
        allowed = tokens[:5] == ("create", "table", "if", "not", "exists")
        allowed |= tokens[:5] == ("create", "index", "if", "not", "exists")
        allowed |= tokens[:6] == ("create", "unique", "index", "if", "not", "exists")
        if not allowed or any(t in tokens for t in ("select", "pragma", "attach", "detach", "drop", "alter", "insert", "update", "delete", "replace", "trigger", "review_calibration_runs", "d1_migrations")):
            raise ValueError("Unsafe or non-idempotent automated migration")


def migration_paths(root=ROOT):
    directory = root / "migrations"
    paths = sorted(directory.iterdir())
    expected = 1
    for path in paths:
        if path.is_symlink() or not path.is_file() or not re.fullmatch(r"\d{4}_[a-z0-9_]+\.sql", path.name):
            raise ValueError(f"Unexpected migration path: {path.name}")
        if int(path.name[:4]) != expected:
            raise ValueError("Migration sequence must be contiguous and unique")
        expected += 1
        if path.name in PINNED:
            if hashlib.sha256(path.read_bytes()).hexdigest() != PINNED[path.name]:
                raise ValueError(f"Applied migration is immutable: {path.name}")
        else:
            verify_new(path.read_text())
    if not set(PINNED).issubset({p.name for p in paths}):
        raise ValueError("Missing historical migration")
    return paths


def expected_schema(paths):
    with sqlite3.connect(":memory:") as db:
        before = set()
        for path in paths:
            db.executescript(path.read_text())
            after = {(kind,name) for kind,name,sql in db.execute(QUERY)}
            if any(name.lower() in {"review_calibration_runs", "d1_migrations"} for _,name in after):
                raise ValueError("Reserved schema object in regular migration")
            if not after - before:
                raise ValueError(f"No new schema objects: {path.name}")
            before = after
        return {(kind,name):normalize(sql) for kind,name,sql in db.execute(QUERY)}


def compare(rows, expected, target, require_complete):
    actual = {(r["type"], r["name"]):normalize(r["sql"]) for r in rows}
    if target == "production" and ("table", "review_calibration_runs") in actual:
        raise ValueError("Calibration schema must never be on production")
    for key, sql in expected.items():
        if key in actual and actual[key] != sql:
            raise ValueError(f"Schema drift: {key[0]} {key[1]}")
        if key not in actual and require_complete:
            raise ValueError(f"Missing migration object: {key[0]} {key[1]}")


def verify_ledger(ledger, paths):
    names = [row["name"] for row in ledger]
    if names != [path.name for path in paths[:len(names)]] or len(names) > len(paths):
        raise ValueError("D1 migration ledger is not a canonical prefix")
    return len(names)


def target_config(target, root=ROOT):
    name, uuid = TARGETS[target]
    config = root / "config" / f"d1-{target}.json"
    parsed = json.loads(config.read_text())
    expected_binding = {"binding":"DB","database_name":name,"database_id":uuid,"migrations_dir":"../migrations"}
    if parsed.get("d1_databases") != [expected_binding] or set(parsed) != {"name","compatibility_date","d1_databases"}:
        raise ValueError("Unexpected D1 migration binding")
    # Check runtime configuration agrees (JSONC trailing commas only).
    runtime = json.loads(re.sub(r",\s*([}\]])", r"\1", (root / "wrangler.jsonc").read_text()))
    binding = runtime["d1_databases"] if target == "production" else runtime["previews"]["d1_databases"]
    if binding != [{k:v for k,v in expected_binding.items() if k != "migrations_dir"}]:
        raise ValueError("Runtime D1 binding does not match migration target")
    return config


def wrangler(config, args, capture=False):
    return subprocess.run([str(ROOT/"node_modules/.bin/wrangler"), "d1", *args, "DB", "--config", str(config), "--remote"],
                          cwd=ROOT, check=True, text=True, capture_output=capture)


def read_remote(config, query):
    result = subprocess.run([str(ROOT/"node_modules/.bin/wrangler"),"d1","execute","DB","--config",str(config),"--remote","--json","--command",query],
                            cwd=ROOT, check=True,text=True,capture_output=True)
    parsed = json.loads(result.stdout)
    if len(parsed) != 1 or parsed[0].get("success") is not True:
        raise ValueError("Unable to verify D1 metadata")
    return parsed[0]["results"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("target",choices=TARGETS)
    parser.add_argument("--apply", action="store_true", help="Explicitly enable remote writes")
    args = parser.parse_args()
    paths = migration_paths()
    expected = expected_schema(paths)
    config = target_config(args.target)
    if not args.apply:
        print(f"{args.target}: {len(paths)} migration files, {len(expected)} objects; no remote access")
        return
    existing = read_remote(config, QUERY)
    compare(existing, expected, args.target, False)
    if any(r["type"] == "table" and r["name"] == "d1_migrations" for r in existing):
        applied = verify_ledger(read_remote(config,"SELECT name FROM d1_migrations ORDER BY id"), paths)
        compare(existing, expected_schema(paths[:applied]), args.target, True)
    # Native Wrangler records each idempotent migration atomically. Previously
    # hand-applied objects are accepted only after matching canonical DDL.
    wrangler(config,["migrations","apply"])
    compare(read_remote(config,QUERY),expected,args.target,True)
    ledger = read_remote(config,"SELECT name FROM d1_migrations ORDER BY id")
    if verify_ledger(ledger, paths) != len(paths):
        raise ValueError("D1 migration ledger unexpected or incomplete")
    print(f"{args.target}: all {len(paths)} migrations and {len(expected)} schema objects verified")


if __name__ == "__main__":
    main()
