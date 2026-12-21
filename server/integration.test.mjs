import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { handle } from "./worker.ts";
import { database } from "./local-db.ts";
import { publicationPdf } from "../test/fixtures/publication-pdf.mjs";

const origin = "https://resume.example";
const serverUrl = new URL("/mcp", origin);
const redirectUrl = "http://127.0.0.1:3999/return";
const dev = { Authorization: "Bearer dev" };
const post = (value) => ({
  method: "POST",
  headers: { ...dev, "Content-Type": "application/json" },
  body: JSON.stringify(value),
});

function harness(DB = database()) {
  return (url, init) => {
    const req = new Request(
      url instanceof Request ? url : new URL(url, origin),
      init,
    );
    assert.equal(new URL(req.url).origin, origin);
    return handle(req, { DB }, true);
  };
}

// Use the real SDK for discovery, DCR, PKCE, token exchange and MCP transport.
// Only the redirect and signed-in consent click are simulated.
async function connect(t, fetchFn, scope) {
  let info, token, verifier, login;
  const provider = {
    redirectUrl,
    clientMetadata: {
      client_name: "Integration agent",
      redirect_uris: [redirectUrl],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope,
    },
    state: () => "example-state",
    clientInformation: () => info,
    saveClientInformation: (value) => {
      info = value;
    },
    tokens: () => token,
    saveTokens: (value) => {
      token = value;
    },
    codeVerifier: () => verifier,
    saveCodeVerifier: (value) => {
      verifier = value;
    },
    redirectToAuthorization: (url) => {
      login = url;
    },
  };
  const challenge = await fetchFn(serverUrl);
  assert.equal(challenge.status, 401);
  const metadata = challenge.headers
    .get("www-authenticate")
    .match(/resource_metadata="([^"]+)"/);
  const options = {
    serverUrl,
    fetchFn,
    scope,
    resourceMetadataUrl: new URL(metadata[1]),
  };
  assert.equal(await auth(provider, options), "REDIRECT");
  const redirect = await fetchFn(login);
  assert.equal(redirect.status, 302);
  const consent = new URL(redirect.headers.get("location"), origin);
  assert.equal(consent.pathname, "/authorize");
  const details = await (
    await fetchFn("/oauth/consent" + consent.search)
  ).json();
  assert.equal(details.scope, scope);
  const result = await (
    await fetchFn(login, post({ decision: "allow" }))
  ).json();
  const callback = new URL(result.redirect_uri);
  assert.equal(callback.searchParams.get("state"), provider.state());
  const authorizationCode = callback.searchParams.get("code");
  assert.equal(
    await auth(provider, { ...options, authorizationCode }),
    "AUTHORIZED",
  );
  assert.equal(token.scope, scope);

  const client = new Client({ name: "Integration agent", version: "1.0" });
  t.after(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(serverUrl, {
      authProvider: provider,
      fetch: fetchFn,
    }),
  );
  const tools = (await client.listTools()).tools.map((tool) => tool.name);
  const raw = (name, args = {}) => client.callTool({ name, arguments: args });
  const call = async (...args) => {
    const result = await raw(...args);
    assert.ok(!result.isError, result.content[0]?.text);
    return JSON.parse(result.content[0].text);
  };
  return { tools, raw, call, token };
}

test("selection-only OAuth agent proposes scoped edits, owner accepts and revokes", async (t) => {
  const fetchFn = harness();
  const agent = await connect(t, fetchFn, "selection");
  assert.deepEqual(agent.tools.sort(), ["selection_list", "selection_propose"]);
  assert.equal((await agent.raw("account_identity")).isError, true);
  assert.equal((await agent.raw("workspace")).isError, true);
  const owner = async (name, args = {}) => {
    const response = await fetchFn("/api/" + name, post(args));
    assert.equal(response.status, 200);
    return response.json();
  };
  const {
    drafts: [draft],
  } = await owner("workspace");
  const [header, section] = draft.children;
  const node = section.children[0];
  await owner("send_ai", {
    id: draft.id,
    revision: draft.revision,
    nodeId: node.id,
    instruction: "Shorten this paragraph",
  });
  const requests = await agent.call("selection_list");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].selection.node.text, node.text);
  assert.equal(JSON.stringify(requests).includes(header.text), false);
  const requestId = requests[0].id;
  const edits = [{ blockId: node.id, text: "I design accessible tools." }];
  const outOfScope = await agent.raw("selection_propose", {
    requestId,
    edits: [{ blockId: header.id, text: "Forbidden" }],
  });
  assert.equal(outOfScope.isError, true);
  assert.deepEqual(
    await agent.call("selection_propose", { requestId, edits }),
    { queued: true, requestId },
  );
  assert.equal((await owner("workspace")).drafts[0].revision, draft.revision);
  assert.equal(
    (await agent.raw("selection_propose", { requestId, edits })).isError,
    true,
  );
  const updated = await owner("review_ai", { requestId, accept: true });
  assert.equal(updated.drafts[0].children[1].children[0].text, edits[0].text);
  assert.deepEqual(await agent.call("selection_list"), []);

  const headers = { Authorization: "Bearer " + agent.token.access_token };
  assert.equal((await fetchFn("/api/grants", { headers })).status, 401);
  const {
    grants: [grant],
  } = await (await fetchFn("/api/grants", { headers: dev })).json();
  assert.equal(grant.scope, "selection");
  const revoked = await fetchFn("/api/grants?id=" + grant.id, {
    method: "DELETE",
    headers: dev,
  });
  assert.equal((await revoked.json()).revoked, true);
  assert.equal(
    (await fetchFn(serverUrl, { method: "POST", headers })).status,
    401,
  );
});

test("published snapshots exclude private data and remain pinned until republished", async (t) => {
  const fetchFn = harness();
  const agent = await connect(t, fetchFn, "read write publish");
  assert.ok(!agent.tools.includes("review_ai"));
  const {
    drafts: [draft],
  } = await agent.call("workspace");
  const { id, revision, name, design, folderId, children } = draft;
  const publicPage = async () => fetchFn("/api/public/review");
  await agent.call("publish", { id, revision, slug: "review", pdfBase64: btoa(publicationPdf()) });
  const first = await (await publicPage()).json();
  assert.equal(first.revision, revision);
  assert.equal(first.name, undefined);
  children[0].text = "Private revision";
  children[1].hidden = true;
  children[0].factId = "research";
  const args = { id, revision, name, design, folderId, children };
  const changed = await agent.call("draft_save", args);
  assert.equal(changed.drafts[0].revision, revision + 1);
  assert.equal((await agent.raw("draft_save", args)).isError, true);
  assert.deepEqual(await (await publicPage()).json(), first);
  const head = { id, revision: revision + 1 };
  const preview = await agent.call("resume_preview", head);
  assert.equal(preview.draft.children[0].text, "Private revision");
  assert.equal(
    new URL(preview.url).searchParams.get("revision"),
    String(head.revision),
  );
  await agent.call("publish", { ...head, slug: "review", pdfBase64: btoa(publicationPdf("New fictional revision")) });
  const republished = await (await publicPage()).json();
  assert.equal(republished.children[0].text, "Private revision");
  assert.equal(republished.children[0].factId, undefined);
  assert.equal(
    republished.children.some((child) => child.id === children[1].id),
    false,
  );
  await agent.call("publish", { ...head, slug: null });
  assert.equal((await publicPage()).status, 404);
});

test("read-only clients cannot escalate via unadvertised tools or a forged web request", async (t) => {
  const fetchFn = harness();
  const agent = await connect(t, fetchFn, "read");
  const {
    drafts: [draft],
  } = await agent.call("workspace");
  const { id, revision } = draft;
  for (const [name, args] of [
    ["folder_save", { name: "Unauthorized" }],
    ["publish", { id, revision, slug: "unauthorized" }],
    [
      "selection_propose",
      { requestId: "x", edits: [{ blockId: "y", text: "No" }] },
    ],
    ["review_ai", { requestId: "x", accept: true }],
  ]) {
    assert.ok(!agent.tools.includes(name));
    assert.equal((await agent.raw(name, args)).isError, true);
  }
  const attempt = post({ name: "Unauthorized" });
  attempt.headers.Authorization = "Bearer " + agent.token.access_token;
  assert.equal((await fetchFn("/api/folder_save", attempt)).status, 401);
  attempt.headers.Origin = "https://unrelated.example";
  assert.equal((await fetchFn(serverUrl, attempt)).status, 403);
  assert.equal((await fetchFn("/api/public/unauthorized")).status, 404);
});

test("copied IDs resolve draft and published nodes without creating a queue entry", async (t) => {
  const fetchFn = harness();
  const agent = await connect(t, fetchFn, "read write publish");
  const {
    drafts: [draft],
  } = await agent.call("workspace");
  const { id, revision, name, folderId, children, design } = draft;
  const node = children[2].children[1];
  const target = { id, revision, nodeId: node.id };
  const { reference } = await agent.call("block_id", {
    ...target,
    state: "draft",
  });
  assert.equal(reference, "resume-ai:v1:draft:" + id + ":1:" + node.id);
  assert.deepEqual(await agent.call("selection_list"), []);
  const result = await agent.call("block_get", { reference });
  assert.equal(result.node.text, node.text);
  assert.equal(result.node.children.length, 0);
  assert.equal(result.id, id);
  assert.equal(
    (
      await agent.raw("block_get", {
        reference: "resume-ai:v1:draft:" + id + ":0:" + node.id,
      })
    ).isError,
    true,
  );
  await agent.call("publish", { id, revision, slug: "link", pdfBase64: btoa(publicationPdf()) });
  const pub = (await agent.call("block_id", { ...target, state: "published" }))
    .reference;
  const proposal = {
    reference: pub,
    instruction: "Shorten",
    edits: [{ blockId: node.id, text: "Reduced registration time." }],
  };
  assert.ok(
    (
      await agent.raw("block_propose", {
        ...proposal,
        edits: [{ blockId: children[0].id, text: "Wrong" }],
      })
    ).isError,
  );
  const { requestId } = await agent.call("block_propose", proposal);
  assert.equal(
    (await agent.call("block_get", { reference: pub })).node.text,
    node.text,
  );
  const reviewed = await fetchFn(
    "/api/review_ai",
    post({ requestId, accept: true }),
  );
  assert.equal(reviewed.status, 200);
  const live = await agent.call("block_get", { reference: pub });
  assert.equal(live.currentRevision, 2);
  assert.equal(live.node.text, node.text);
  assert.equal((await agent.raw("block_propose", proposal)).isError, true);
  children[2].hidden = true;
  await agent.call("draft_save", {
    id,
    name,
    folderId,
    revision: 2,
    children,
    design,
  });
  assert.equal(
    (await agent.raw("block_id", { ...target, state: "draft", revision: 3 }))
      .isError,
    true,
  );
  await agent.call("publish", { id, revision: 3, slug: null });
  assert.equal(
    (await agent.raw("block_get", { reference: pub })).isError,
    true,
  );
});

test("read-scoped MCP can discover real variants without implying render availability", async (t) => {
  const agent = await connect(t, harness(), "read");
  assert.ok(agent.tools.includes("account_identity"));
  assert.deepEqual(await agent.call("account_identity"), {
    subject: "demo", label: "Synthetic demo account",
  });
  assert.ok(agent.tools.includes("font_catalog"));
  const noto = await agent.call("font_catalog", { family: "noto sans", weight: 400, style: "italic" });
  assert.equal(noto.family, "Noto Sans");
  assert.equal(noto.requestedVariantCatalogued, true);
  assert.equal(noto.font.pdfSupport, "remote_static_faces_unverified");
  assert.deepEqual(noto.warnings, ["remote_faces_not_verified"]);
  assert.equal(noto.glyphCoverageVerified, false);
  assert.equal(noto.variableAxesSupported, false);

  const space = await agent.call("font_catalog", { family: "Space Grotesk", weight: 700, style: "normal" });
  assert.equal(space.requestedVariantCatalogued, true);
  const missing = await agent.call("font_catalog", { family: "Space Grotesk", weight: 700, style: "italic" });
  assert.equal(missing.requestedVariantCatalogued, false);
  assert.ok(missing.warnings.includes("variant_not_in_catalog"));
  const math = await agent.call("font_catalog", { family: "CMSY10" });
  assert.equal(math.font, null);
  assert.deepEqual(math.warnings, ["family_not_in_catalog"]);
  const color = await agent.call("font_catalog", { family: "Bungee Spice" });
  assert.deepEqual(color.warnings, ["color_font_not_supported_in_pdf"]);
  const page = await agent.call("font_catalog", { query: "noto", limit: 1 });
  assert.equal(page.fonts.length, 1);
  assert.ok(page.total > 1);
  assert.equal(page.nextOffset, 1);
  const next = await agent.call("font_catalog", { query: "noto", offset: page.nextOffset, limit: 1 });
  assert.notEqual(page.fonts[0].family, next.fonts[0].family);
  assert.equal((await agent.raw("font_catalog", { limit: 5000 })).isError, true);
  assert.equal((await agent.raw("font_catalog", { family: "Noto Sans", query: "Noto" })).isError, true);
});

test("OAuth read scope stages import evidence via the SDK without workspace writes or public access", async (t) => {
  const db = database();
  const fetchFn = harness(db);
  const agent = await connect(t, fetchFn, "read");
  const selection = await connect(t, fetchFn, "selection");
  const ownerTables = async () => {
    const workspaces = await db.prepare("SELECT count(*) AS total FROM workspaces").first();
    const revisions = await db.prepare("SELECT count(*) AS total FROM revisions").first();
    return [workspaces.total, revisions.total];
  };
  const before = await ownerTables();
  const args = { format: "pdf", rows: [
    { sourceId: "employment", kind: "experience-heading", runs: [{ text: "Employment" }] },
    { sourceId: "role", kind: "role", page: 1, runs: [{ text: "Fictional Engineer" }],
      date: { text: "2020–24", basis: "separate-right-aligned-cell" } },
    { sourceId: "detail", kind: "paragraph", runs: [{ text: "Preserve the prose." }] },
  ] };
  assert.ok(agent.tools.includes("import_stage"));
  assert.equal(agent.tools.includes("draft_save"), false);
  assert.equal(agent.tools.includes("publish"), false);
  assert.equal(selection.tools.includes("import_stage"), false);
  assert.equal((await selection.raw("import_stage", args)).isError, true);
  const result = await agent.call("import_stage", args);
  assert.equal(result.status, "unverified_candidate");
  assert.equal(result.children[0].kind, undefined);
  assert.equal(result.children[0].children[0].dates, "2020–24");
  assert.equal(result.children[0].children[0].children[0].text, "Preserve the prose.");
  assert.ok(result.warnings.some((warning) => warning.code === "experience_hierarchy_unconfirmed"));
  assert.deepEqual(await ownerTables(), before);
  assert.equal((await fetchFn("/api/public/import-stage")).status, 404);
  assert.equal((await fetchFn("/api/import_stage", {
    method: "POST", body: JSON.stringify(args), headers: { "Content-Type": "application/json" },
  })).status, 401);
});

test("only the signed-in editor can unlock; locks cover API and MCP mutations, revisions and publication", async t => {
  const fetchFn = harness();
  const agent = await connect(t, fetchFn, "read write publish");
  const send = (tool, body, sameOrigin = true, headers = dev) => fetchFn("/api/" + tool, {
    method: "POST", headers: { ...headers, ...(sameOrigin && { Origin: origin }), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const ok = async (tool, args = {}) => {
    const res = await send(tool, args);
    assert.equal(res.status, 200, await res.clone().text());
    return res.json();
  };
  const { folders, templates } = await ok("workspace");
  const create = { name: "Lock fixture", folderId: folders[0].id, design: templates[0].design, children: [
    { id: "header", type: "header", text: "Avery Example" },
    { id: "section", type: "section", text: "Projects", children: [
      { id: "project", type: "paragraph", text: "Site", richText: [{ text: "Site", href: "https://example.test", bold: true }] },
    ] },
  ] };
  let draft = (await ok("draft_save", create)).drafts.find(d => d.name === create.name);
  const ref = () => ({ id: draft.id, revision: draft.revision });
  const pick = s => s.drafts.find(d => d.id === draft.id);
  const input = () => ({ ...ref(), name: draft.name, folderId: draft.folderId, children: structuredClone(draft.children), design: draft.design });
  const lock = async mode => { draft = pick(await ok("draft_lock", { ...ref(), mode })); };
  assert(!agent.tools.includes("draft_lock"));
  assert.equal((await send("draft_lock", {...ref(),mode:"resume"}, false)).status, 403);
  assert.equal((await send("draft_lock", {...ref(),mode:"resume"}, true, {Authorization: "Bearer " + agent.token.access_token})).status, 401);
  assert.equal((await agent.raw("draft_lock", {...ref(),mode:"resume"})).isError, true);
  const stale = input();
  await lock("template");
  assert.equal(draft.lockMode, "template");
  assert.equal((await send("draft_save", stale)).status, 400);
  for (const modify of [
    d => { d.design = { ...d.design, size: 17 }; },
    d => { d.children.reverse(); },
    d => { d.children[0].hidden = true; },
    d => { d.children[1].pageBreakBefore = true; },
    d => { d.children[1].children[0].richText[0].href = "https://example.org"; },
    d => { d.children[1].children[0].richText[0].bold = false; },
    d => { d.name = "Different"; },
  ]) {
    const attempt = input(); modify(attempt);
    assert.equal((await agent.raw("draft_save", attempt)).isError, true);
  }
  const valid = input();
  valid.children[0].text = "Avery Revised";
  valid.children[1].children[0].text = "Project site";
  valid.children[1].children[0].richText[0].text = "Project site";
  draft = pick(await agent.call("draft_save", valid));
  assert.equal(draft.children[0].text, "Avery Revised");
  draft = pick(await ok("publish", { ...ref(), slug: "locked-fixture", pdfBase64: btoa(publicationPdf()) }));
  const pin = draft.publishedRevision;
  await lock("resume");
  assert.equal(draft.publishedRevision, pin);
  for (const [key, args] of [
    ["draft_save", input()],
    ["draft_fork", {...ref(), name: "Blocked fork" }],
    ["restore", {...ref(), fromRevision: 1}],
    ["remove", {id: draft.id, collection: "drafts"}],
    ["publish", {...ref(), slug: null }],
    ["send_ai", {...ref(), nodeId: "header", instruction: "Change text" }],
  ]) assert.equal((await send(key, args)).status, 400, key);
  const published = await fetchFn("/api/public/locked-fixture");
  assert.equal(published.status, 200);
  assert.equal((await published.json()).revision, pin);
  assert.equal((await agent.raw("draft_save", input())).isError, true);
  await lock("unlocked");
  assert.equal(draft.lockMode, undefined);
  assert.equal((await send("draft_save", valid)).status, 400, "unlock never revives a stale write");
  assert.equal((await send("draft_save", input())).status, 200);
});

// Architecture proof only. This seeds a hypothetical field directly on an isolated
// fixture DB to test existing projections. No supported API persists this field.
test("source continuation envelope needs owner-only gating, CAS and explicit JSON projections", async t => {
  const db=database();
  const fetchFn=harness(db);
  const agent=await connect(t,fetchFn,"read write publish");
  const send=(key,args={},sameOrigin=true,headers=dev)=>fetchFn("/api/"+key,{
    method:"POST",headers:{...headers,...(sameOrigin?{Origin:origin}:{}),"Content-Type":"application/json"},
    body:JSON.stringify(args),
  });
  const ok=async(key,args={})=>{
    const res=await send(key,args);
    assert.equal(res.status,200,await res.clone().text());
    return res.json();
  };
  const stage=await ok("import_stage",{format:"pdf",rows:[
    {sourceId:"fictional-note-37",kind:"paragraph",page:1,runs:[{text:"Project sample 37"}]},
    {sourceId:"fictional-note-38",kind:"paragraph",page:2,runs:[{text:"Project sample 38"}]},
  ]});
  assert.deepEqual(stage.provenance.map(x=>[x.blockId,x.page]),[["import-row-1",1],["import-row-2",2]]);
  assert(!agent.tools.includes("draft_lock"));
  assert(!agent.tools.includes("draft_accept_source_continuation"));
  const ws=await ok("workspace");
  const create={name:"Synthetic owner continuation",folderId:ws.folders[0].id,design:ws.templates[0].design,children:stage.children};
  assert((await agent.raw("draft_save",{...create,sourceContinuation:{beforeId:"import-row-1",afterId:"import-row-2"}})).isError);
  assert((await agent.raw("draft_save",{...create,children:stage.children.map((n,i)=>i===1?{...n,sourceContinuation:true}:n)})).isError);
  assert((await agent.raw("draft_accept_source_continuation",{})).isError);
  let draft=(await ok("draft_save",create)).drafts.find(d=>d.name===create.name);
  const ref=()=>({id:draft.id,revision:draft.revision});
  const pick=ws=>ws.drafts.find(x=>x.id===draft.id);
  const stale={...create,...ref()};
  const lock=()=>({...ref(),mode:"resume"});
  assert.equal((await send("draft_lock",lock(),false)).status,403);
  assert.equal((await send("draft_lock",lock(),true,{Authorization:"Bearer "+agent.token.access_token})).status,401);
  draft=pick(await ok("draft_lock",lock()));
  assert.equal((await send("draft_save",stale)).status,400);
  assert.equal((await send("draft_save",{...create,...ref()})).status,400);
  draft=pick(await ok("draft_lock",{...ref(),mode:"unlocked"}));
  const launch=await Promise.all([send("draft_save",{...create,...ref()}),send("draft_save",{...create,...ref()})]);
  assert.deepEqual(launch.map(x=>x.status).sort(),[200,400]);
  draft=pick(await ok("workspace"));
  draft=pick(await ok("publish",{...ref(),slug:"synthetic-owner-continuation",pdfBase64:btoa(publicationPdf())}));
  const marker={beforeId:"import-row-1",afterId:"import-row-2",revision:draft.revision};
  const rev=await db.prepare("SELECT uid,data FROM revisions WHERE draft=? AND revision=?").bind(draft.id,draft.revision).first();
  const privateJSON=JSON.stringify({...JSON.parse(rev.data),sourceContinuation:marker});
  await db.prepare("UPDATE revisions SET data=? WHERE uid=? AND draft=? AND revision=?").bind(privateJSON,rev.uid,draft.id,draft.revision).run();
  const state=await db.prepare("SELECT data FROM workspaces WHERE uid=?").bind(rev.uid).first();
  const data=JSON.parse(state.data);
  data.drafts=data.drafts.map(d=>d.id===draft.id?{...d,sourceContinuation:marker}:d);
  await db.prepare("UPDATE workspaces SET data=? WHERE uid=?").bind(JSON.stringify(data),rev.uid).run();
  const publicResponse=await fetchFn("/api/public/synthetic-owner-continuation");
  assert.equal(publicResponse.status,200);
  assert(!JSON.stringify(await publicResponse.json()).includes("sourceContinuation"),"Public projection is allowlisted");
  assert.deepEqual(pick(await agent.call("workspace",{})).sourceContinuation,undefined,
    "Owner-scoped MCP workspace must omit server-private envelope");
  assert.deepEqual((await agent.call("published_snapshot",{id:draft.id})).sourceContinuation,undefined,
    "Owner-scoped MCP published snapshot must omit server-private envelope");
  const historicalRevision=draft.revision;
  const fork=await agent.call("draft_fork",{...ref(),name:"Synthetic redacted fork"});
  assert.equal(fork.drafts.find(d=>d.name==="Synthetic redacted fork").sourceContinuation,undefined);
  draft=pick(await ok("draft_save",{...create,...ref()}));
  assert.equal((await agent.call("history",{id:draft.id})).find(d=>d.revision===historicalRevision).sourceContinuation,undefined);
  const restored=pick(await ok("restore",{...ref(),fromRevision:historicalRevision}));
  assert.equal(restored.sourceContinuation,undefined);
});

test("source continuation envelope owner-only acceptance and read", async t => {
  const db=database(), fetchFn=harness(db), agent=await connect(t,fetchFn,"read write publish");
  const send=(key,args={},sourceOrigin=origin,headers=dev)=>fetchFn("/api/"+key,{
    method:"POST",headers:{...headers,Origin:sourceOrigin,"Content-Type":"application/json"},body:JSON.stringify(args),
  });
  const ok=async(key,args={})=>{const res=await send(key,args);assert.equal(res.status,200,await res.clone().text());return res.json();};
  const w=await ok("workspace");
  const evidence={format:"pdf",rows:[
    {sourceId:"owner-first-sentinel",kind:"paragraph",page:1,runs:[{text:"Note 37"}]},
    {sourceId:"owner-second-sentinel",kind:"paragraph",page:2,runs:[{text:"Note 38"}]},
  ]};
  const stage=await ok("import_stage",evidence);
  let draft=(await ok("draft_save",{folderId:w.folders[0].id,name:"Owner continuation fixture",
    design:{paper:"A4",font:"Inter",size:10,margin:6,gap:7,align:"left",color:"#9c243a"},children:stage.children})).drafts.at(-1);
  const pick=w=>w.drafts.find(x=>x.id===draft.id);
  const head=()=>({id:draft.id,revision:draft.revision});
  const accept="draft_source_continuation_accept", read="draft_source_continuation_read";
  for(const [key,args] of [[accept,{...head(),...evidence}],[read,head()]]){
    assert(!agent.tools.includes(key));
    assert((await agent.raw(key,args)).isError);
    assert.equal((await send(key,args,"https://elsewhere.example")).status,403);
    assert.equal((await send(key,args,origin,{Authorization:"Bearer "+agent.token.access_token})).status,401);
  }
  draft=pick(await ok("draft_lock",{...head(),mode:"template"}));
  assert.equal((await send(accept,{...head(),...evidence})).status,400);
  draft=pick(await ok("draft_lock",{...head(),mode:"unlocked"}));
  assert.equal(await ok(read,head()),null);
  const pinned=head();
  const invalid={...evidence,rows:evidence.rows.map((r,i)=>i?{...r,page:4}:r)};
  assert.equal((await send(accept,{...pinned,...invalid})).status,400);
  const replies=await Promise.all([send(accept,{...pinned,...evidence}),send(accept,{...pinned,...evidence})]);
  assert.deepEqual(replies.map(x=>x.status).sort(),[200,400]);
  draft=pick(await ok("workspace"));
  assert.equal(draft.revision,pinned.revision+1);
  assert.equal(draft.sourceContinuation,undefined);
  assert.equal((await send(read,pinned)).status,400);
  assert.deepEqual(await ok(read,head()),{revision:draft.revision,beforeId:"import-row-1",afterId:"import-row-2"});
  assert.equal(pick(await agent.call("workspace",{})).sourceContinuation,undefined);
  const stored=await db.prepare("SELECT data FROM revisions WHERE draft=? AND revision=?").bind(draft.id,draft.revision).first();
  assert(!stored.data.includes("owner-first-sentinel")&&!stored.data.includes("owner-second-sentinel"));
});
