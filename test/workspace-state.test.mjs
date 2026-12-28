import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceWorkspace,
  afterWorkspaceSave,
  clearWorkspaceCache,
  makeWorkspaceRevalidator,
  readWorkspaceCache,
  readWorkspaceSession,
  restoreWorkspaceSession,
  writeWorkspaceCache,
  writeWorkspaceSession,
} from "../web/workspace-state.ts";

const saved = { id: "d1", revision: 3, folderId: "f1", name: "Fictional resume", children: [], design: {} };
const savedSecond = { ...saved, id: "d2" };
const folders = [{ id: "f1" }];

function memoryStore() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("recovers editor view and dirty draft only for the verified account", () => {
  const storage = memoryStore();
  const view = { draftId: "d1", selected: "block-2", tab: "Design", page: "Editor", mobilePreview: true };
  const pending = { ...saved, name: "My unsaved edit" };
  assert.equal(writeWorkspaceSession("u1", { view, draft: pending }, storage), true);
  assert.deepEqual(readWorkspaceSession("u2", storage), {});
  const recovered = restoreWorkspaceSession(readWorkspaceSession("u1", storage), [saved], folders, null);
  assert.equal(recovered.pending.name, "My unsaved edit");
  assert.equal(recovered.selected, "block-2");
  assert.equal(recovered.tab, "Design");
  assert.equal(recovered.mobilePreview, true);
  assert.equal(recovered.conflict, false);
});

test("preserves local edits for manual conflict resolution after server advances", () => {
  const record = { draft: { ...saved, name: "Local unsaved" } };
  const loaded = { ...saved, revision: saved.revision + 1 };
  const restored = restoreWorkspaceSession(record, [loaded], folders, null);
  assert.equal(restored.conflict, true);
  assert.equal(restored.pending.revision, saved.revision);
  assert.equal(restored.pending.name, "Local unsaved");
  assert.equal(restoreWorkspaceSession(record, [savedSecond], folders, null).pending, null);
});

test("explicit draft links take precedence over previously selected clean view", () => {
  const record = { view: { draftId: "d1", page: "Resumes", tab: "History", selected: "old" } };
  const restored = restoreWorkspaceSession(record, [saved, savedSecond], folders, "d2");
  assert.equal(restored.active.id, "d2");
  assert.equal(restored.page, "Editor");
  assert.equal(restored.tab, "Content");
  assert.equal(restored.selected, undefined);
});

test("storage denial is non-fatal", () => {
  const forbidden = {
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("QuotaError"); },
  };
  assert.deepEqual(readWorkspaceSession("u1", forbidden), {});
  assert.equal(writeWorkspaceSession("u1", { view: {}, draft: saved }, forbidden), false);
});

test("concurrent text changes survive an in-flight autosave", () => {
  assert.equal(afterWorkspaceSave(saved, saved, { ...saved, revision: 4 }), null);
  assert.deepEqual(afterWorkspaceSave({ ...saved, name: "New" }, saved, { ...saved, revision: 4 }), {
    ...saved, revision: 4, name: "New",
  });
  assert.strictEqual(afterWorkspaceSave(savedSecond, saved, { ...saved, revision: 4 }), savedSecond);
});

test("out-of-order refresh does not replace a newer visible snapshot", () => {
  const owner = {};
  const a = advanceWorkspace(null, { version: 5 }, owner);
  assert.equal(advanceWorkspace(a, { version: 4 }, owner), a);
  assert.equal(advanceWorkspace(a, { version: 5 }, owner), a);
  assert.equal(advanceWorkspace(a, { version: 6 }, owner).value.version, 6);
  const different = {};
  assert.equal(advanceWorkspace(a, { version: 1 }, different).owner, different);
});

test("refresh coalesces requests, skips hidden tabs and backs off focus bursts", async () => {
  let now = 0, visible = false, count = 0, finish;
  const trigger = makeWorkspaceRevalidator(() => {
    count++;
    return new Promise((resolve) => { finish = resolve; });
  }, () => visible, () => now);
  assert.equal(trigger(), null);
  const initial = trigger({ initial: true });
  assert.equal(trigger(), initial);
  await Promise.resolve();
  assert.equal(count, 1);
  finish();
  await initial;
  visible = true;
  assert.equal(trigger(), null);
  now = 1501;
  const following = trigger();
  await Promise.resolve();
  assert.equal(count, 2);
  finish();
  await following;
});

test("SWR workspace cache is owner-isolated, validated, clearable, and safe on storage failure", () => {
  const storage = memoryStore();
  const payload = { version: 4, drafts: [saved], folders, facts: [], templates: [], requests: [] };
  const validate = (raw) => {
    if (!raw || typeof raw !== "object" || typeof raw.version !== "number") throw new Error("invalid");
    return raw;
  };
  assert.equal(writeWorkspaceCache("u1", payload, storage), true);
  assert.deepEqual(readWorkspaceCache("u1", validate, storage), payload);
  assert.equal(readWorkspaceCache("u2", validate, storage), null);
  assert.equal(readWorkspaceCache(null, validate, storage), null);
  assert.equal(readWorkspaceCache("u1", () => { throw new Error("bad shape"); }, storage), null);
  clearWorkspaceCache("u1", storage);
  assert.equal(readWorkspaceCache("u1", validate, storage), null);
  const broken = {
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("QuotaError"); },
    removeItem() { throw new Error("SecurityError"); },
  };
  assert.equal(writeWorkspaceCache("u1", payload, broken), false);
  assert.equal(readWorkspaceCache("u1", validate, broken), null);
  clearWorkspaceCache("u1", broken);
});
