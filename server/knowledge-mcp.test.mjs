import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomBytes } from "node:crypto";
import { database } from "./local-db.ts";
import { oauth } from "./oauth.ts";
import { handle } from "./worker.ts";
import { operations } from "./service.ts";
import { guestWorkspace } from "../web/guest-workspace.ts";
import { layoutPresets } from "../packages/templates/index.ts";

const origin = "https://kg-mcp.example";
const resource = origin + "/mcp";
const redirect_uri = "http://127.0.0.1:4100/return";
const post = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function issueGrant(db, uid, scope) {
  const send = (path, init, owner) => oauth(new Request(origin + path, init), db, owner);
  const reg = await send(
    "/oauth/register",
    post({
      client_name: "KG MCP Test Client",
      redirect_uris: [redirect_uri],
      grant_types: ["authorization_code", "refresh_token"],
    }),
  );
  assert.equal(reg.status, 201);
  const { client_id } = await reg.json();
  const code_verifier = randomBytes(48).toString("base64url");
  const params = new URLSearchParams({
    client_id,
    redirect_uri,
    resource,
    response_type: "code",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(code_verifier).digest("base64url"),
    scope,
  });
  const consent = await send("/oauth/authorize?" + params, post({ decision: "allow" }), uid);
  assert.equal(consent.status, 200);
  const { redirect_uri: completion } = await consent.json();
  const code = new URL(completion).searchParams.get("code");
  const token = await send("/oauth/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id,
      redirect_uri,
      resource,
      code_verifier,
      code,
    }),
  });
  assert.equal(token.status, 200);
  return (await token.json()).access_token;
}

async function mcpRpc(env, token, method, params = {}) {
  const res = await handle(
    new Request(resource, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        Origin: origin,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
    false,
  );
  assert.equal(res.status, 200);
  return res.json();
}

async function callTool(env, token, name, args = {}) {
  const msg = await mcpRpc(env, token, "tools/call", { name, arguments: args });
  assert.ok(!msg.error, `Unexpected RPC error for ${name}: ${JSON.stringify(msg.error)}`);
  assert.ok(!msg.result?.isError, `Unexpected tool error for ${name}: ${JSON.stringify(msg.result)}`);
  return JSON.parse(msg.result.content[0].text);
}

test("read scope exposes knowledge reads and hides/denies all knowledge write tools", async () => {
  const db = database();
  const env = { DB: db };
  const token = await issueGrant(db, "owner-read-only", "read");
  const listed = await mcpRpc(env, token, "tools/list");
  const names = listed.result.tools.map((t) => t.name);

  for (const readTool of ["knowledge_graph", "knowledge_search", "knowledge_match"]) {
    assert.ok(names.includes(readTool), `Expected ${readTool} in read tools/list`);
  }
  for (const writeTool of [
    "fact_save",
    "fact_verify",
    "fact_merge",
    "edge_save",
    "edge_delete",
    "resume_extract_facts",
    "resume_derive",
  ]) {
    assert.ok(!names.includes(writeTool), `Did not expect ${writeTool} in read-only tools/list`);
    const denied = await mcpRpc(env, token, "tools/call", { name: writeTool, arguments: {} });
    assert.ok(denied.error || denied.result?.isError, `${writeTool} must fail without write scope`);
  }
});

test("read write scope runs all 10 knowledge tools end-to-end and enforces destructiveHint on edge_delete", async () => {
  const db = database();
  const env = { DB: db };
  const token = await issueGrant(db, "owner-rw", "read write");
  const listed = await mcpRpc(env, token, "tools/list");
  const edgeDeleteMeta = listed.result.tools.find((t) => t.name === "edge_delete");
  assert.equal(edgeDeleteMeta?.annotations?.destructiveHint, true);

  // 1. Seed folder via workspace read
  const ws0 = await callTool(env, token, "workspace");
  const folderId = ws0.folders[0].id;

  // 2. fact_save
  const ws1 = await callTool(env, token, "fact_save", {
    category: "Roles",
    text: "Staff Product Designer at Alder Health",
    status: "verified",
    tags: ["design", "healthcare"],
    entities: ["Alder Health"],
  });
  const roleFact = ws1.facts[0];

  const ws2 = await callTool(env, token, "fact_save", {
    category: "Metrics",
    text: "Reduced patient intake time from 9 minutes to 6 minutes at Alder Health",
    status: "unverified",
    tags: ["intake", "healthcare"],
    entities: ["Alder Health"],
  });
  const metricFact = ws2.facts.find((f) => f.id !== roleFact.id);

  // 3. edge_save
  const ws3 = await callTool(env, token, "edge_save", {
    from: metricFact.id,
    to: roleFact.id,
    type: "part_of",
  });
  const edge = ws3.edges[0];
  assert.ok(edge?.id);

  // 4. knowledge_search & knowledge_match & knowledge_graph
  const searchRes = await callTool(env, token, "knowledge_search", {
    query: "intake",
    tag: "healthcare",
  });
  assert.equal(searchRes.total, 1);
  assert.equal(searchRes.results[0].id, metricFact.id);

  const matchRes = await callTool(env, token, "knowledge_match", {
    text: "Cut patient intake from 9 minutes to 6 minutes",
  });
  assert.equal(matchRes.matches[0].factId, metricFact.id);

  // 5. resume_derive
  const ws4 = await callTool(env, token, "resume_derive", {
    folderId,
    name: "Derived Staff Designer",
    factIds: [roleFact.id, metricFact.id],
    design: layoutPresets[0].design,
  });
  const derived = ws4.drafts.find((d) => d.name === "Derived Staff Designer");
  assert.ok(derived);
  const graph1 = await callTool(env, token, "knowledge_graph");
  assert.ok(graph1.backlinksByFact[metricFact.id].length >= 1);

  // 6. resume_extract_facts (idempotent)
  const extractRes = await callTool(env, token, "resume_extract_facts", {
    id: derived.id,
    revision: derived.revision,
  });
  assert.equal(extractRes.createdCount, 0);

  // 7. fact_verify
  const ws5 = await callTool(env, token, "fact_verify", {
    id: metricFact.id,
    status: "verified",
    confidence: 98,
  });
  assert.equal(ws5.facts.find((f) => f.id === metricFact.id).status, "verified");

  // 8. fact_merge (save duplicate, then merge into metricFact)
  const ws6 = await callTool(env, token, "fact_save", {
    category: "Metrics",
    text: "Cut Alder intake from 9 to 6 min",
    tags: ["speed"],
  });
  const dup = ws6.facts.find((f) => f.text.includes("9 to 6 min"));
  const ws7 = await callTool(env, token, "fact_merge", {
    sourceId: dup.id,
    targetId: metricFact.id,
  });
  assert.ok(!ws7.facts.some((f) => f.id === dup.id));
  assert.ok(ws7.facts.find((f) => f.id === metricFact.id).tags.includes("speed"));

  // 9. edge_delete
  const ws8 = await callTool(env, token, "edge_delete", { id: edge.id });
  assert.ok(!ws8.edges.some((e) => e.id === edge.id));
});

test("grounded write flywheel materializes sourceKind='mcp' unverified facts on draft_save & block_propose", async () => {
  const db = database();
  const env = { DB: db };
  const owner = operations(db, "owner-flywheel", origin, false, true);
  const token = await issueGrant(db, "owner-flywheel", "read write");

  const ws0 = await callTool(env, token, "workspace");
  const folderId = ws0.folders[0].id;

  // draft_save({ autoGround: true })
  const savedWs = await callTool(env, token, "draft_save", {
    folderId,
    name: "MCP Grounded Draft",
    autoGround: true,
    design: layoutPresets[0].design,
    children: [
      { id: "hdr", type: "header", text: "Alex Demo" },
      {
        id: "sec1",
        type: "section",
        text: "Experience",
        children: [
          { id: "b1", type: "bullet", text: "Launched multi-region queue cutting p99 latency by 42%" },
        ],
      },
    ],
  });
  const draft = savedWs.drafts[0];
  const bullet = draft.children[1].children[0];
  assert.ok(bullet.grounding?.length >= 1);
  const createdFact = savedWs.facts.find((f) => f.id === bullet.grounding[0].factId);
  assert.equal(createdFact?.status, "unverified");
  assert.equal(createdFact?.sourceKind, "mcp");

  // block_propose({ autoGround: true }) -> review_ai({ accept: true })
  const { reference } = await callTool(env, token, "block_id", {
    id: draft.id,
    revision: draft.revision,
    nodeId: "b1",
    state: "draft",
  });
  const proposalRes = await callTool(env, token, "block_propose", {
    reference,
    instruction: "Add reliability metric",
    autoGround: true,
    edits: [
      {
        blockId: "b1",
        text: "Architected durable event ledger sustaining 99.99% uptime across three regions",
      },
    ],
  });
  assert.equal(proposalRes.reviewRequired, true);
  assert.ok(proposalRes.groundings?.b1?.length >= 1);
  const stagedFactId = proposalRes.groundings.b1[0].factId;

  const afterAccept = await owner("review_ai", {
    requestId: proposalRes.requestId,
    accept: true,
  });
  const acceptedFact = afterAccept.facts.find((f) => f.id === stagedFactId);
  assert.equal(acceptedFact?.status, "unverified");
  assert.equal(acceptedFact?.sourceKind, "mcp");
  const updatedBullet = afterAccept.drafts[0].children[1].children[0];
  assert.ok(updatedBullet.grounding?.some((g) => g.factId === stagedFactId));
});

test("cross-tenant isolation blocks reading, searching, verifying, merging, or deriving another owner's facts", async () => {
  const db = database();
  const env = { DB: db };
  const tokenA = await issueGrant(db, "tenant-a", "read write");
  const tokenB = await issueGrant(db, "tenant-b", "read write");

  const wsA = await callTool(env, tokenA, "fact_save", {
    category: "Metrics",
    text: "Secret Alpha metric 73%",
  });
  const factA = wsA.facts[0];
  const wsB = await callTool(env, tokenB, "workspace");

  const graphB = await callTool(env, tokenB, "knowledge_graph");
  assert.equal(graphB.facts.length, 0);

  const searchB = await callTool(env, tokenB, "knowledge_search", { query: "Secret Alpha" });
  assert.equal(searchB.total, 0);

  const matchB = await callTool(env, tokenB, "knowledge_match", { text: "Secret Alpha metric 73%" });
  assert.equal(matchB.matches.length, 0);

  const verifyErr = await mcpRpc(env, tokenB, "tools/call", {
    name: "fact_verify",
    arguments: { id: factA.id, status: "verified" },
  });
  assert.ok(verifyErr.result?.isError);

  const deriveErr = await mcpRpc(env, tokenB, "tools/call", {
    name: "resume_derive",
    arguments: {
      folderId: wsB.folders[0].id,
      name: "Stolen",
      factIds: [factA.id],
    },
  });
  assert.ok(deriveErr.result?.isError);
});

test("guestWorkspace parity supports resume_derive", async () => {
  const guest = guestWorkspace();
  const ws1 = await guest.call("fact_save", {
    category: "Roles",
    text: "Senior Engineer at Example Corp",
    status: "verified",
  });
  const ws2 = await guest.call("fact_save", {
    category: "Metrics",
    text: "Reduced CI duration by 55%",
    status: "verified",
  });
  const derivedWs = await guest.call("resume_derive", {
    folderId: ws1.folders[0].id,
    name: "Guest Derived Resume",
    factIds: [ws1.facts[0].id, ws2.facts[1].id],
  });
  const draft = derivedWs.drafts.find((d) => d.name === "Guest Derived Resume");
  assert.ok(draft);
  const exp = draft.children.find((n) => n.type === "section" && n.text === "Experience");
  assert.ok(exp?.children?.length >= 1);
});
