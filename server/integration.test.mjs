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

test('structured knowledge is retained without presentation through the owner API', async () => {
  const fetchFn = harness();
  const response = await fetchFn('/api/fact_save', post({ category: 'Education', text: 'Example University', content: [{ id:'education-fact', type:'role', text:'Example University', style:{color:'#123456'}, children:[{id:'detail-fact',type:'list',text:'',children:[{id:'bullet-fact',type:'bullet',text:'BSc computing'}]}] }] }));
  assert.equal(response.status, 200, await response.clone().text());
  const workspace = await response.json();
  const fact = workspace.facts.find(f => f.text === 'Example University');
  assert.equal(fact.content.style, undefined);
  assert.equal(fact.content.children[0].children[0].text, 'BSc computing');
  const read = await (await fetchFn('/api/workspace', post({}))).json();
  assert.equal(read.facts.find(f => f.id === fact.id).content.type, 'role');
});


test('owner structured knowledge default reuse skips hidden roots in the saved revision and public projection', async () => {
  const {contentFromFacts}=await import('../web/knowledge-content.ts');
  const {projectVisibleNodes}=await import('./resume-contract.ts');
  const fetchFn=harness();
  const privateFact = {category:'Skills',text:'Skills',content:[{id:'hidden-source-section',type:'section',text:'Skills',hidden:true,children:[{id:'private-source-leaf',type:'paragraph',text:'Owner private restricted content'}]}]};
  let response=await fetchFn('/api/fact_save',post(privateFact));assert.equal(response.status,200,await response.clone().text());
  response=await fetchFn('/api/fact_save',post({category:'Skills',text:'Fictional visible skill'}));assert.equal(response.status,200,await response.clone().text());
  const ws=await response.json(),before=structuredClone(ws.facts),result=contentFromFacts(ws.facts);
  assert.equal(result.applied.some(f=>f.text==='Fictional visible skill'),true);
  assert.equal(result.applied.some(f=>f.content?.hidden),false);
  response=await fetchFn('/api/draft_save',post({folderId:ws.folders[0].id,name:'Fictional knowledge draft',children:result.children,design:ws.templates[0].design}));
  assert.equal(response.status,200,await response.clone().text());
  const saved=await response.json(),draft=saved.drafts.find(d=>d.name==='Fictional knowledge draft');
  assert.deepEqual(saved.facts,before);
  assert.doesNotMatch(JSON.stringify(draft.children),/Owner private restricted content/);
  assert.doesNotMatch(JSON.stringify(projectVisibleNodes(draft.children)),/Owner private restricted content/);
  const preview=await fetchFn('/api/resume_preview',post({id:draft.id,revision:draft.revision}));assert.equal(preview.status,200,await preview.clone().text());
  const projection=(await preview.json()).draft;
  assert.doesNotMatch(JSON.stringify(projection.children),/Owner private restricted content/);
  assert.match(JSON.stringify(projection.children),/Fictional visible skill/);
});

test("history metadata is available to read-scoped MCP owners, not selection-only agents", async (t) => {
  const fetchFn = harness();
  const read = await connect(t, fetchFn, "read");
  const selection = await connect(t, fetchFn, "selection");
  assert.ok(read.tools.includes("history_metadata"));
  assert.ok(!selection.tools.includes("history_metadata"));
  const workspace = await read.call("workspace");
  const draft = workspace.drafts[0];
  const metadata = await read.call("history_metadata", { id: draft.id });
  assert.equal(metadata.length, 1);
  assert.equal(metadata[0].revision, draft.revision);
  assert.ok(Number.isSafeInteger(metadata[0].savedAt));
  assert.equal(draft.savedAt, undefined);
  assert.equal((await selection.raw("history_metadata", { id: draft.id })).isError, true);
  assert.equal((await read.raw("history_metadata", { id: "fictional-not-owned" })).isError, true);
});

test("bulk actions share owner and OAuth write controls, only new agent drafts auto-tag", async t => {
  const fetchFn = harness();
  const reader = await connect(t, fetchFn, "read");
  assert(!reader.tools.includes("draft_batch"));
  const agent = await connect(t, fetchFn, "read write");
  assert(agent.tools.includes("draft_batch"));
  const manual = async (key, input) => {
    const response = await fetchFn("/api/" + key, post(input));
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const first = (await agent.call("workspace")).drafts[0];
  const ref = ({id,revision}) => ({id,revision});
  const create = {name:"Sample",folderId:first.folderId,design:first.design,children:first.children};
  const a = (await manual("draft_save",create)).drafts.at(-1);
  const b = (await agent.call("draft_save",create)).drafts.at(-1);
  assert.equal(a.aiTagged,undefined);
  assert.equal(b.aiTagged,true);
  const c = (await agent.call("draft_fork",{...ref(a),name:"Variant"})).drafts.at(-1);
  const d = (await manual("draft_fork",{...ref(b),name:"Copy"})).drafts.at(-1);
  assert.equal(c.aiTagged,true);
  assert.equal(d.aiTagged,undefined);
  const batch = {action:"archive",targets:[ref(a),ref(b)]};
  assert.equal((await reader.raw("draft_batch",batch)).isError,true);
  const archived = (await agent.call("draft_batch",batch)).drafts.filter(x=>x.archivedAt);
  assert.equal(archived.length,2);
  assert.equal((await agent.raw("draft_batch",batch)).isError,true);
  assert.equal((await manual("draft_batch",{action:"restore",targets:archived.map(ref)})).drafts.some(x=>x.archivedAt),false);
});
