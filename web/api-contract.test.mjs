import assert from "node:assert/strict";
import test from "node:test";
import { consentData, previewData, workspaceData } from "./api-contract.ts";

const header = { id: "header", type: "header", text: "Example Candidate" };
const draft = { id: "d1", revision: 1, design: {}, children: [header] };

test("typed reader and workspace accept existing partial designs", () => {
  assert.equal(previewData(draft), draft);
  assert.deepEqual(previewData({ ...draft, design: undefined }).design, {});
  assert.equal(workspaceData({
    version: 1, drafts: [{ ...draft, name: "Example", folderId: "folder" }],
    folders: [], requests: [], facts: [], templates: [],
  }).drafts[0].name, "Example");
});

test("API boundary rejects invalid data without adding fallback records", () => {
  assert.throws(() => previewData({ ...draft, children: [null] }), /invalid/i);
  assert.throws(() => workspaceData({ version: 1, drafts: [draft] }), /invalid/i);
  assert.throws(() => consentData({ client_name: "Example", scope: [] }), /invalid/i);
});

test("workspace contracts accept seeded records and reject malformed collection entries", async () => {
  const { seed } = await import("../server/seed.ts");
  const workspace = { ...seed(true), version: 4 };
  assert.equal(workspaceData(workspace), workspace);
  for (const collection of ["folders", "facts", "templates", "requests"]) {
    assert.throws(() => workspaceData({ ...workspace, [collection]: [{}] }), /invalid/i);
  }
});

test("workspace operation contracts validate history, comparison and grant wire shapes", async () => {
  const { workspaceResult } = await import("./workspace-actions.ts");
  const record = { ...draft, name: "Example", folderId: "folder" };
  assert.deepEqual(workspaceResult("history", [record]), [record]);
  assert.throws(() => workspaceResult("history", [draft]), /invalid/i);
  const order = { blockId: null, field: "order", original: ["a", "b"], local: ["a", "b"], incoming: ["b", "a"], conflict: false };
  assert.deepEqual(workspaceResult("draft_compare", [order]), [order]);
  assert.throws(() => workspaceResult("draft_compare", [{ ...order, original: null }]), /invalid/i);
  const grant = { id: "g1", client_name: "Example", scope: "read", created_at: 1, expires_at: 2 };
  assert.deepEqual(workspaceResult("grants", { grants: [grant] }), [grant]);
  assert.throws(() => workspaceResult("grants", [grant]), /invalid/i);
  assert.deepEqual(workspaceResult("revoke", { revoked: false }), { revoked: false });
});
