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
