import test from "node:test";
import assert from "node:assert/strict";
import { database } from "../server/local-db.ts";
import { operations } from "../server/service.ts";
import { guestAccountPayload, guestWorkspace, readGuestHandoff, setGuestHandoff } from "./guest-workspace.ts";
import { startContent } from "./workspace-content.ts";

test("guest edits only enter account storage on explicit promotion with a new private identity", async (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("A guest draft made a network call"));
  const guest = guestWorkspace();
  const blank = guest.read();
  const created = await guest.call("draft_save", { name: "Guest test", folderId: blank.folders[0].id,
    children: startContent(), design: blank.templates[0].design });
  const original = created.drafts[0];
  const update = await guest.call("draft_save", { ...original, name: "Guest draft, edited" });
  const draft = update.drafts[0];
  assert.equal(draft.revision, 2);
  assert.equal(guestWorkspace().read().drafts.length, 0);
  await assert.rejects(guest.call("publish", { id: draft.id, revision: draft.revision, slug: "not-public" }), /Sign in/u);
  const account = operations(database(), "synthetic-owner", "https://example.test");
  const initial = await account("workspace", {});
  assert.equal(initial.drafts.length, 0);
  const input = guestAccountPayload(draft, initial.folders[0].id);
  assert.equal(input.id, undefined);
  assert.equal(input.revision, undefined);
  const accountState = await account("draft_save", input);
  const saved = accountState.drafts[0];
  assert.notEqual(saved.id, draft.id);
  assert.equal(saved.name, draft.name);
  assert.deepEqual(saved.children, draft.children);
  assert.deepEqual(saved.design, draft.design);
  assert.equal(saved.slug, undefined);
});

test("OAuth handoff is written only explicitly, cleared, and expires", () => {
  const map = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true, value: {
      setItem: (id, value) => map.set(id, value), getItem: (id) => map.get(id), removeItem: (id) => map.delete(id),
    },
  });
  try {
    assert.equal(readGuestHandoff(), undefined);
    const draft = { id: "fixture", name: "Fictional", children: [] };
    assert.equal(setGuestHandoff(draft), true);
    assert.deepEqual(readGuestHandoff(), draft);
    const key = [...map.keys()][0];
    map.set(key, JSON.stringify({ at: Date.now() - 16 * 60_000, draft }));
    assert.equal(readGuestHandoff(), undefined);
    assert.equal(map.size, 0);
    assert.equal(setGuestHandoff(draft), true);
    setGuestHandoff(null);
    assert.equal(map.size, 0);
  } finally {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else delete globalThis.sessionStorage;
  }
});

test("guest cannot create, mutate, or delete reusable templates; account owner can",async(t)=>{
  t.mock.method(globalThis,"fetch",()=>assert.fail("Guest template operation made a network call"));
  const guest=guestWorkspace();
  const before=structuredClone(guest.read());
  const preset=before.templates[0];
  for(const payload of [{name:"Private template",design:preset.design},{id:preset.id,name:"Changed built-in",design:preset.design}]){
    await assert.rejects(guest.call("template_save",payload),/Sign in/);
    assert.deepEqual(guest.read(),before);
  }
  await assert.rejects(guest.call("remove",{collection:"templates",id:preset.id}),/Sign in/);
  assert.deepEqual(guest.read(),before);
  const draft=await guest.call("draft_save",{name:"Local preset",folderId:before.folders[0].id,children:startContent(),design:preset.design});
  assert.deepEqual(draft.drafts[0].design,preset.design);
  assert.deepEqual(draft.templates,before.templates);
  const db=database(), owner=operations(db,"template-owner","https://example.test"), other=operations(db,"template-other","https://example.test");
  const created=await owner("template_save",{name:"Owner-only design",design:preset.design});
  const custom=created.templates.find(t=>t.name==="Owner-only design");assert(custom);
  assert(!(await other("workspace",{})).templates.some(t=>t.id===custom.id));
  const edited=await owner("template_save",{id:custom.id,name:"Renamed owner-only design",design:{...custom.design,color:"#123456"}});
  assert.equal(edited.templates.find(t=>t.id===custom.id).design.color,"#123456");
  const removed=await owner("remove",{collection:"templates",id:custom.id});
  assert(!removed.templates.some(t=>t.id===custom.id));
});

test("guest archive preserves origin and rejects a stale multi-delete",async()=>{
  const guest=guestWorkspace();
  const {folders,templates}=guest.read();
  for(const name of ["Fictional designer","Fictional engineer"])
    await guest.call("draft_save",{name,folderId:folders[0].id,children:startContent(),design:templates[0].design});
  const targets=()=>guest.read().drafts.map(({id,revision})=>({id,revision}));
  const before=targets();
  await guest.call("draft_batch",{action:"tag_ai",targets:before});
  await guest.call("draft_batch",{action:"archive",targets:targets()});
  for(const draft of guest.read().drafts){
    assert.equal(draft.aiTagged,true);
    assert.deepEqual(draft.archivedFrom,folders[0]);
  }
  await assert.rejects(guest.call("draft_batch",{action:"delete",targets:[targets()[0],before[1]]}),/conflict/);
  assert.equal(guest.read().drafts.length,2);
  await guest.call("draft_batch",{action:"restore",targets:targets()});
  assert(guest.read().drafts.every(d=>!d.archivedAt&&d.folderId===folders[0].id));
});
