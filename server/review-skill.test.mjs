import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { database } from "./local-db.ts";
import { oauth } from "./oauth.ts";
import { handle } from "./worker.ts";
import { catalog } from "./service.ts";
import { reviewMcpTools } from "./review-mcp.ts";
import { hostedReviewAvailable } from "./review-hosted.ts";
import { hostedReviewPolicy } from "./review-usage.ts";
import { skillRegistry } from "../skills/registry.ts";

const origin="https://review-skill.example";
const resource=origin+"/mcp";
const redirect_uri="http://127.0.0.1:4000/return";
const reviewTools=Object.keys(reviewMcpTools);
const post=body=>({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function readGrant(db,scope="read",reviewAvailable=false){
  const send=(path,init,uid)=>oauth(new Request(origin+path,init),db,uid,undefined,undefined,reviewAvailable);
  const registered=await send("/oauth/register",post({client_name:"Synthetic review skill client",redirect_uris:[redirect_uri],grant_types:["authorization_code","refresh_token"]}));
  assert.equal(registered.status,201);
  const {client_id}=await registered.json(),code_verifier=randomBytes(48).toString("base64url");
  const params=new URLSearchParams({client_id,redirect_uri,resource,response_type:"code",code_challenge_method:"S256",code_challenge:createHash("sha256").update(code_verifier).digest("base64url"),scope});
  const consent=await send("/oauth/authorize?"+params,post({decision:"allow"}),"synthetic-skill-owner");
  assert.equal(consent.status,200);
  const {redirect_uri:completion}=await consent.json();
  const code=new URL(completion).searchParams.get("code");
  const token=await send("/oauth/token",{method:"POST",body:new URLSearchParams({grant_type:"authorization_code",client_id,redirect_uri,resource,code_verifier,code})});
  assert.equal(token.status,200);
  return (await token.json()).access_token;
}
function rpc(env,token,method,params={}){
  return handle(new Request(resource,{method:"POST",headers:{"Authorization":"Bearer "+token,Origin:origin,"Content-Type":"application/json","Accept":"application/json, text/event-stream"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})}),env,true);
}

test("review skill registry is read-only, versioned and separates actual discovery from conditional hosted tools",()=>{
  const registry=skillRegistry(origin);
  const review=registry.skills.find(skill=>skill.name==="resume-ai-review");
  assert.ok(review);
  assert.deepEqual(review.scopes,["read"]);
  assert.deepEqual(review.optionalScopes,["review"]);
  assert.equal(review.installUrl,"https://github.com/unownone/resume-ai/tree/main/skills/resume-ai-review");
  assert.deepEqual(review.conditionalHostedReview,{scopes:["read","review"],tools:reviewTools,availability:"gated-check-tools-list"});
  assert.ok(review.tools.every(tool=>catalog[tool]?.scope==="read"));
  assert.ok(review.tools.every(tool=>!reviewTools.includes(tool)));
  for(const skill of registry.skills){
    const markdown=readFileSync(new URL("../"+skill.path,import.meta.url),"utf8");
    assert.match(markdown,new RegExp("^name: "+skill.name+"$","m"));
    assert.ok(markdown.includes("version: "+skill.version),skill.name+" version must match registry");
  }
  const general=readFileSync(new URL("../skills/resume-ai/SKILL.md",import.meta.url),"utf8");
  assert.match(general,/Hosted Jev is the only supported review experience/);
  assert.match(general,/Omit the job description for document quality alone/);
  assert.doesNotMatch(general,/Use the existing local evidence checker|Import local result|Keep local reviews offline/);
  assert.match(registry.setupPrompt,/resume-ai-review/);
  assert.match(registry.setupPrompt,/if the marketplace plugin does not bundle it/);
  assert.match(registry.setupPrompt,/tools\/list/);
});

test("actual MCP read discovery exposes the review skill but never enables dark review tools or credits",async()=>{
  const db=database();
  const token=await readGrant(db);
  // A key and runtime flag alone never enable a nonproduction binding.
  const env={DB:db,HOSTED_REVIEW_ENABLED:"true",TYPESAFE_API_KEY:"synthetic-not-a-secret"};
  assert.equal(hostedReviewAvailable(env),false);
  const initial=await db.prepare("SELECT COUNT(*) AS count FROM review_credit_events").first();
  for(const scope of ["read","read review","review"]){
    // Local synthetic row only: represents a hypothetical existing reviewed
    // grant while the policy is disabled; do NOT make review scope requestable on disabled deployments.
    await db.prepare("UPDATE oauth_grants SET scope=?").bind(scope).run();
    const listed=await rpc(env,token,"tools/list");
    assert.equal(listed.status,200);
    const message=await listed.json();
    // SDK omits the tools/list method entirely when the grant exposes no
    // tools, rather than returning an empty list.
    if(!scope.includes("read")&&message.error)assert.equal(message.error.code,-32601);
    else assert.ok(message.result?.tools,JSON.stringify({scope,message}));
    const names=(message.result?.tools??[]).map(tool=>tool.name);
    assert.equal(names.includes("skill_registry"),scope.includes("read"));
    assert.ok(reviewTools.every(name=>!names.includes(name)));
    assert.ok(!names.includes("draft_save"));
    if(scope.includes("read")){
      const response=await rpc(env,token,"tools/call",{name:"skill_registry",arguments:{}});
      assert.equal(response.status,200);
      const payload=JSON.parse((await response.json()).result.content[0].text);
      assert.equal(payload.skills.find(skill=>skill.name==="resume-ai-review").conditionalHostedReview.availability,"gated-check-tools-list");
      assert.equal(payload.connection.url,resource);
    }
    const denied=await rpc(env,token,"tools/call",{name:"review_usage",arguments:{}});
    const denial=await denied.json();
    assert.ok(denial.error||denial.result?.isError,"Disabled hosted tool must not dispatch");
  }
  const metadata=await handle(new Request(origin+"/.well-known/oauth-authorization-server"),env,true);
  assert.ok(!(await metadata.json()).scopes_supported.includes("review"));
  assert.deepEqual(await db.prepare("SELECT COUNT(*) AS count FROM review_credit_events").first(),initial);
});

test("production OAuth advertises review only while active; explicit read plus review required",async t=>{
  t.mock.method(Date,"now",()=>hostedReviewPolicy.expiresAt-60_000);
  const db=database();
  const env={DB:db,FIREBASE_PROJECT:"jobos-509314",HOSTED_REVIEW_ENABLED:"true",TYPESAFE_API_KEY:"synthetic-not-a-secret"};
  const metadata=async env=>await (await handle(new Request(origin+"/.well-known/oauth-authorization-server"),env,true)).json();
  assert.ok((await metadata(env)).scopes_supported.includes("review"));
  assert.ok(!(await metadata({...env,HOSTED_REVIEW_ENABLED:"false"})).scopes_supported.includes("review"));
  const readOnly=await readGrant(db);
  const list=async token=>((await (await rpc(env,token,"tools/list")).json()).result?.tools??[]).map(tool=>tool.name);
  const readNames=await list(readOnly);
  assert.ok(reviewTools.every(name=>!readNames.includes(name)));
  const reviewToken=await readGrant(db,"read review",true);
  const names=await list(reviewToken);
  assert.ok(reviewTools.every(name=>names.includes(name)));
  const usage=await rpc(env,reviewToken,"tools/call",{name:"review_usage",arguments:{}});
  assert.equal(usage.status,200);
  const result=JSON.parse((await usage.json()).result.content[0].text);
  assert.equal(result.balance.available,5);
  // Usage is local accounting only, no dispatch or credit commit.
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM review_attempts").first()).n,0);
  const disabled=await rpc({...env,HOSTED_REVIEW_ENABLED:"false"},reviewToken,"tools/list");
  assert.ok(((await disabled.json()).result?.tools??[]).every(tool=>!reviewTools.includes(tool.name)));
});
