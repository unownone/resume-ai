import assert from "node:assert/strict";
import test from "node:test";
import { catalog } from "../server/service.ts";
import { projectVisibleNodes, verifyTree } from "../server/resume-contract.ts";
import { projectVisibleNode } from "../packages/domain/index.ts";
import { latex } from "../packages/latex/index.ts";
import { trailingDetailRuns } from "../packages/domain/trailing-detail.ts";

const design = { font: "Inter", paper: "A4", size: 11, gap: 7, margin: 16, align: "left", color: "#884444" };
const title = { id: "synthetic", type: "subtitle", text: "Example Project", typography: { font: "Source Serif 4", size: 12 },
  richText: [{ text: "Example Project", href: "https://example.test/project" }] };
const detail = { text: "Documentation", href: "https://example.test/docs" };
const withDetail = { ...title, trailingDetail: detail };
const input = { name: "Synthetic", folderId: "fixture", design, children: [withDetail] };

test("right-side details round trip without modifying the title or its typography", () => {
  assert.deepEqual(catalog.draft_save.inputSchema.parse(input).children, [withDetail]);
  for (const projected of [projectVisibleNodes([withDetail])[0], projectVisibleNode(withDetail)]) {
    assert.deepEqual(projected, { ...withDetail, children: [] });
  }
  assert.deepEqual(verifyTree([withDetail], [title]).differences, [{ id: title.id, issue: "field", field: "trailingDetail" }]);
  assert.match(latex(input), /\\href\{https:\/\/example\.test\/project\}\{Example Project\}\\hfill \{\\href\{https:\/\/example\.test\/docs\}\{Documentation\}\}/u);
});

test("invalid right-side links, blank text, and incompatible date rows are rejected", () => {
  for (const node of [
    { ...withDetail, type: "role" },
    { ...withDetail, text: "", richText: [] },
    { ...withDetail, dates: "2020–2024" },
    { ...withDetail, trailingDetail: { text: " " } },
    { ...withDetail, trailingDetail: { text: "label\nnew line" } },
    { ...withDetail, trailingDetail: { ...detail, href: "javascript:alert(1)" } },
    { ...withDetail, trailingDetail: { ...detail, href: "https://user:password@example.test" } },
  ]) assert.equal(catalog.draft_save.inputSchema.safeParse({ ...input, children: [node] }).success, false);
  assert.deepEqual(trailingDetailRuns({ text: "Label", href: "javascript:alert(1)" }), [{ text: "Label" }]);
  assert.deepEqual(trailingDetailRuns(detail), [detail]);
});
