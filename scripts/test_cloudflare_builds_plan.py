import copy
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

path = Path(__file__).with_name("cloudflare_builds_plan.py")
module_spec = importlib.util.spec_from_file_location("cloudflare_builds_plan", path)
mod = importlib.util.module_from_spec(module_spec)
module_spec.loader.exec_module(mod)
SPEC = json.loads((path.parents[1] / "config/cloudflare-builds-release.json").read_text())
PROD_TOKEN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
PREVIEW_TOKEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
TAG = "1234" * 8
PID = "abcd" * 8


def settings(base, token, env):
    return {**copy.deepcopy(base), "build_token_uuid": token, "environment_variables": env}


def fixture():
    env = {name: {"is_secret": True, "value": "secret-value-not-for-logs"}
           for name in SPEC["production_secret_names"]}
    env.update({name: {"is_secret": False, "value": "nonsecret-ID-not-for-logs"}
                for name in SPEC["production_variable_names"]})
    env.update({name: {"is_secret": False, "value": value}
                for name, value in SPEC["production_flags"].items()})
    ordinary = settings(SPEC["previews_base_config"], PREVIEW_TOKEN, {})
    env["CLOUDFLARE_ACCOUNT_ID"] = {"is_secret":False, "value":SPEC["account_id"]}
    return {"account_id":SPEC["account_id"],"worker":{"id":"resume-v2","tag":TAG},
            "config":{"script_tag":TAG, "git_repository":copy.deepcopy(SPEC["repository"]),
                      "previews_enabled":True,
                      "production_settings":settings(SPEC["production_settings"], PROD_TOKEN, env),
                      "previews_base_config":ordinary},
            "previews":[{"preview_id":PID,"settings":copy.deepcopy(ordinary)}]}


class PlanTests(unittest.TestCase):
    def test_no_drift_still_manual_review(self):
        result = mod.plan(fixture(), SPEC)
        self.assertEqual(result["drift"], [])
        self.assertEqual(result["status"], "CONFIG_MATCHES_REVIEW_REQUIRED")
        self.assertTrue(result["read_only"])

    def test_wrong_repo_or_worker_fails_closed(self):
        for key in ("repo_id", "branch"):
            data = fixture()
            data["config"]["git_repository"][key] = "not-expected"
            with self.assertRaises(mod.PlanError):
                mod.plan(data, SPEC)
        data = fixture()
        data["worker"]["id"] = "wrong-worker"
        with self.assertRaises(mod.PlanError):
            mod.plan(data, SPEC)

    def test_shared_and_stale_existing_preview_token(self):
        data = fixture()
        data["config"]["previews_base_config"]["build_token_uuid"] = PROD_TOKEN
        result = mod.plan(data, SPEC)
        self.assertEqual([d["target"] for d in result["drift"] if d["field"]=="build_token_uuid"],
                         ["preview base","existing preview #1"])
        self.assertNotIn(PROD_TOKEN, json.dumps(result))

    def test_secret_and_unexpected_plain_preview_vars_not_printed(self):
        data = fixture()
        data["previews"][0]["settings"]["environment_variables"] = {
            "PRIVATE-KEY-NAME": {"value":"SECRET-1234", "is_secret":True},
            "unknown": {"value":"PLAINTEXT-1234", "is_secret":False}
        }
        result = mod.plan(data, SPEC)
        out = json.dumps(result)
        for value in ("PRIVATE-KEY-NAME","SECRET-1234","PLAINTEXT-1234","secret-value-not-for-logs","nonsecret-ID-not-for-logs"):
            self.assertNotIn(value, out)
        self.assertEqual(result["drift"][0]["count"],2)

    def test_unknown_secret_metadata_rejected(self):
        data = fixture()
        data["previews"][0]["settings"]["environment_variables"] = {"X":{"value":None}}
        with self.assertRaises(mod.PlanError):
            mod.plan(data,SPEC)

    def test_preview_only_production_flag_defaults_false(self):
        data = fixture()
        data["config"]["production_settings"]["environment_variables"]["RESUME_CF_MANAGED_DEPLOY_ENABLED"]["value"]="true"
        result = mod.plan(data,SPEC)
        self.assertEqual(result["drift"][0]["desired"],"false")
        self.assertEqual(mod.plan(data,SPEC,production=True)["drift"],[])

    def test_existing_preview_inventory_missing_fails(self):
        data=fixture()
        del data["previews"]
        with self.assertRaises(mod.PlanError):
            mod.plan(data,SPEC)

    def test_incomplete_list_fails_closed(self):
        with patch.object(mod,"get",return_value={"result":[{}],"result_info":{"total_pages":2}}):
            with self.assertRaises(mod.PlanError):
                mod.complete_list("/accounts/foo", "test-token")

    def test_live_only_uses_verified_read_endpoints(self):
        data=fixture()
        calls=[]
        root="/accounts/"+SPEC["account_id"]
        base=root+"/builds/workers/"+TAG
        mapping={root+"/workers/scripts":[data["worker"]],base:data["config"],
                 base+"/previews":[{"preview_id":PID}],base+"/previews/"+PID:data["previews"][0]}
        def fake_get(path,token):
            calls.append(path)
            return {"result":mapping[path]}
        with patch.object(mod,"get",side_effect=fake_get):
            self.assertEqual(mod.read_live(SPEC["account_id"],"TEST_READ_TOKEN",SPEC),data)
        self.assertEqual(calls,list(mapping))

    def test_wrong_cloudflare_account_id_fails_review(self):
        data=fixture()
        data["config"]["production_settings"]["environment_variables"]["CLOUDFLARE_ACCOUNT_ID"]["value"]="c"*32
        result=mod.plan(data,SPEC)
        self.assertEqual(result["drift"][0]["field"],"CLOUDFLARE_ACCOUNT_ID")
        self.assertNotIn("c"*32,json.dumps(result))

    def test_wrong_snapshot_account_stops(self):
        data=fixture()
        data["account_id"]="b"*32
        with self.assertRaises(mod.PlanError):
            mod.plan(data,SPEC)

    def test_old_direct_deploy_detected(self):
        data=fixture()
        data["config"]["production_settings"]["deploy_command"]="npx wrangler deploy"
        result=mod.plan(data,SPEC)
        self.assertEqual(result["drift"][0]["desired"],"python3 scripts/cloudflare_rollout.py release")


if __name__ == "__main__":
    unittest.main()
