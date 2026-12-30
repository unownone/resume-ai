import json
import os
from pathlib import Path
import subprocess
import unittest

import cloudflare_preview_smoke as smoke

ROOT = Path(__file__).resolve().parents[1]


class SmokeGuardTests(unittest.TestCase):
    def test_target_only_immutable_preview(self):
        sha = "a" * 64
        self.assertEqual(smoke.validate_target("https://394f315a.resumes-preview.ikr.one/", sha),
                         "https://394f315a.resumes-preview.ikr.one")
        self.assertEqual(smoke.validate_target("https://394f315a-release-gate.resumes-preview.ikr.one", sha),
                         "https://394f315a-release-gate.resumes-preview.ikr.one")
        for target in ("https://resumes.ikr.one", "https://release-gate.resumes-preview.ikr.one",
                       "https://394f315a.resumes-preview.ikr.one.evil.test", "http://394f315a.resumes-preview.ikr.one",
                       "https://394f315a.resumes-preview.ikr.one:443", "https://394f315a.resumes-preview.ikr.one/?access_token=x",
                       "https://user@394f315a.resumes-preview.ikr.one"):
            with self.subTest(target=target), self.assertRaises(smoke.SmokeError):
                smoke.validate_target(target, sha)
        with self.assertRaises(smoke.SmokeError):
            smoke.validate_target("https://394f315a.resumes-preview.ikr.one", "bad")

    def test_missing_credentials_fail_before_network(self):
        env = {k:v for k,v in os.environ.items() if k not in smoke.SECRETS}
        r = subprocess.run(["python3", "scripts/cloudflare_preview_smoke.py", "--url",
                            "https://394f315a.resumes-preview.ikr.one", "--sha", "a" * 64],
                           env=env, cwd=ROOT, capture_output=True, text=True, timeout=10)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("Missing owner-provisioned", r.stderr)

    def test_wrong_uid_or_nonempty_workspace_no_mutation(self):
        for identity, ws in (("wrong", {}), ("fixture", {"facts":["other"]})):
            calls = []
            def api(name, args):
                calls.append(name)
                return {"subject": identity} if name == "account_identity" else ws
            with self.assertRaises(smoke.SmokeError):
                smoke.smoke(api, lambda path: "/resume", "fixture")
            self.assertTrue(set(calls) <= {"workspace", "account_identity"})

    @unittest.skipUnless((ROOT / "node_modules/zod").exists(), "Run npm ci for local actual API")
    def test_actual_service_and_cleanup_repeatedly(self):
        # Actual production operations + SQLite memory, local harness only.
        # No remote calls and no credentials.
        js = """
import { database } from "./server/local-db.ts";
import { operations } from "./server/service.ts";
import { createInterface } from "node:readline";
const call=operations(database(), "fixture", "https://synthetic.example", false, true);
for await (const line of createInterface({input:process.stdin})) {
  try { const [name,args]=JSON.parse(line); console.log(JSON.stringify({ok:await call(name,args)})); }
  catch(e){console.log(JSON.stringify({error:String(e)}));}
}
"""
        p = subprocess.Popen(["node", "--input-type=module", "-e", js], cwd=ROOT,
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        def api(name,args):
            p.stdin.write(json.dumps([name,args])+"\n")
            p.stdin.flush()
            result=json.loads(p.stdout.readline())
            if "error" in result:
                raise AssertionError(result["error"])
            return result["ok"]
        try:
            for _ in range(2):
                smoke.smoke(api, lambda path: "<html>Resume AI /</html>", "fixture")
        finally:
            p.stdin.close()
            p.wait(timeout=10)
            p.stdout.close()


    @unittest.skipUnless((ROOT / "node_modules/zod").exists(), "Run npm ci for local actual OAuth")
    def test_actual_mcp_pkce_across_immutable_origins_and_revoke(self):
        js = """
import { database } from "./server/local-db.ts";
import { operations } from "./server/service.ts";
import { oauth } from "./server/oauth.ts";
import { handle } from "./server/worker.ts";
import { createInterface } from "node:readline";
const db=database(), uid="fixture", env={DB:db};
const initial="https://12345678.resumes-preview.ikr.one";
const reg=await oauth(new Request(initial+"/oauth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({client_name:"Resume AI release-gate smoke",redirect_uris:["http://127.0.0.1:43892/callback"],grant_types:["authorization_code"]})}),db);
console.log(JSON.stringify({ok:(await reg.json()).client_id}));
for await (const line of createInterface({input:process.stdin})) {
  try {
    const {origin,name,args,path,auth,data,form,method}=JSON.parse(line);
    if(name){console.log(JSON.stringify({ok:await operations(db,uid,origin,false,true)(name,args)}));continue;}
    const headers={Origin:origin,Accept:"application/json, text/event-stream"};
    let body;
    if(data!=null){headers["Content-Type"]="application/json";body=JSON.stringify(data);}
    if(form!=null){headers["Content-Type"]="application/x-www-form-urlencoded";body=new URLSearchParams(form);}
    if(auth && auth!=="web")headers.Authorization="Bearer "+auth;
    const req=new Request(origin+path,{method:method||(body?"POST":"GET"),headers,body});
    const response=path==="/mcp"?await handle(req,env,false):await oauth(req,db,auth==="web"?uid:undefined);
    if(response.status!==200)throw Error("HTTP "+response.status);
    console.log(JSON.stringify({ok:await response.json()}));
  }catch(e){console.log(JSON.stringify({error:String(e)}));}
}
"""
        p=subprocess.Popen(["node","--input-type=module","-e",js],cwd=ROOT,
              stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
        client_id=json.loads(p.stdout.readline())["ok"]
        def call(payload):
            p.stdin.write(json.dumps(payload)+"\n")
            p.stdin.flush()
            result=json.loads(p.stdout.readline())
            if "error" in result: raise AssertionError(result["error"])
            return result["ok"]
        try:
            for origin in ("https://12345678.resumes-preview.ikr.one",
                           "https://abcdef01-release-gate.resumes-preview.ikr.one"):
                def send(path, **kwargs): return call(dict(origin=origin,path=path,**kwargs))
                def web(name,args): return call(dict(origin=origin,name=name,args=args))
                smoke.mcp_smoke(send,web,lambda path: "<html>Resume AI</html>","fixture",client_id,origin)
                self.assertEqual(send("/api/grants",auth="web")["grants"],[])
                smoke.safe_workspace(web("workspace",{}))
        finally:
            p.stdin.close()
            p.wait(timeout=10)
            p.stdout.close()

if __name__ == "__main__":
    unittest.main()
