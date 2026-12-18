import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./local-db.mjs";
import { operations, catalog } from "./service.mjs";
import { layoutPresets } from "../packages/templates/index.mjs";
test("new layout presets reach old workspaces and persist through revision history", async () => {
  const db = database();
  const call = operations(db, "owner", "http://localhost", true);
  const {
    drafts: [draft],
  } = await call("workspace", {});
  const old = {
    folders: [{ id: draft.folderId, name: "Home" }],
    templates: [],
    drafts: [draft],
    facts: [],
    requests: [],
  };
  await db
    .prepare("UPDATE workspaces SET data=? WHERE uid='owner'")
    .bind(JSON.stringify(old))
    .run();
  const { templates } = await call("workspace", {});
  assert.equal(templates.length, layoutPresets.length);
  for (const preset of templates)
    assert.deepEqual(
      catalog.draft_save.inputSchema.parse({ ...draft, design: preset.design })
        .design,
      preset.design,
    );
  const preset = templates[0];
  const result = await call("draft_save", { ...draft, design: preset.design });
  const preview = await call("resume_preview", { id: draft.id, revision: 2 });
  assert.deepEqual(preview.draft.design, preset.design);
  assert.equal(result.templates.length, templates.length);
  await call("remove", { id: preset.id, collection: "templates" });
  assert.equal(
    (await call("workspace", {})).templates.length,
    templates.length - 1,
  );
  const ref = await call("block_id", {
    id: draft.id,
    revision: 2,
    nodeId: draft.children[0].id,
    state: "draft",
  });
  await assert.rejects(
    operations(db, "someone-else", "http://localhost")("block_get", ref),
  );
});
