import assert from "node:assert/strict";
import test from "node:test";
import { createEditorStore, createWorkspaceInbox } from "./workspace-redux.ts";

const draft = { id:"d", name:"Synthetic", revision:3, folderId:"f", children:[], design:{}, slug:null };
const workspace = (version, drafts = [draft]) => ({ kind:"workspace", version, value:{ version, drafts,
  folders:[], facts:[], templates:[], requests:[] } });
function publish(store, who, generation, snapshot) {
  store.dispatch({type:"workspace/snapshot", owner:who, generation, snapshot});
}
test("Redux inbox keeps accepted state through duplicate and out-of-order refreshes", () => {
  const store = createWorkspaceInbox("one");
  publish(store, "one", 0, workspace(5));
  const same = store.getState();
  publish(store, "one", 0, workspace(5));
  publish(store, "one", 0, workspace(4));
  assert.equal(store.getState(), same);
  publish(store, "one", 0, workspace(6, [{ ...draft }]));
  assert.equal(store.getState().snapshot.value.drafts[0], draft);
  publish(store, "one", 0, workspace(7, [{ ...draft, slug:"published", publishedRevision:3 }]));
  assert.equal(store.getState().snapshot.value.drafts[0].slug,"published");
});
test("sign-out and re-sign-in reject earlier generations even for the same UID", () => {
  const store = createWorkspaceInbox("one");
  publish(store,"one",0,workspace(5));
  store.dispatch({ type:"workspace/identity", owner:null, generation:1 });
  assert.equal(store.getState().snapshot,null);
  store.dispatch({ type:"workspace/identity", owner:"one", generation:2 });
  publish(store,"one",0,workspace(6));
  publish(store,"other",2,workspace(7));
  assert.equal(store.getState().snapshot,null);
  publish(store,"one",2,workspace(1));
  assert.equal(store.getState().snapshot.version,1);
});
test("editor store preserves the buffer across navigation updates and ignores no-ops", () => {
  const store = createEditorStore({ tab:"Content", selected:"a", pending:{...draft}, zoom:0.75 });
  const pending = store.getState().pending;
  store.patch({tab:"Design",selected:"b"});
  assert.equal(store.getState().pending,pending);
  assert.equal(store.getState().zoom,0.75);
  const before = store.getState();
  store.change("tab","Design");
  assert.equal(store.getState(),before);
  store.change("zoom",z=>z+0.1);
  assert.equal(store.getState().zoom,0.85);
});
