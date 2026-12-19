import test from "node:test";
import assert from "node:assert/strict";
import { documentFonts } from "../web/document-fonts.ts";

test("reports document default and every stored nested direct font assignment, without hidden text", () => {
  const result = documentFonts("Noto Sans", [{
    id: "section", type: "section", text: "Case studies", typography: { font: "Space Grotesk" },
    children: [
      { id: "nested", type: "paragraph", text: "Visible details" },
      { id: "hidden", type: "paragraph", text: "Private example", hidden: true,
        children: [{ id: "date", type: "paragraph", text: "Private child", style: { font: "CMSY10" } }] },
      { id: "paragraph", type: "paragraph", text: "Summary", style: { font: "Noto Sans" },
        typography: { font: "Space Grotesk" } },
    ],
  }]);
  assert.deepEqual(result.map(({ family, source, documentDefault, uses }) => [family, source, documentDefault, uses.map(x => x.id)]), [
    ["Noto Sans", "Google Fonts", true, ["paragraph"]],
    ["Space Grotesk", "Google Fonts", false, ["section", "paragraph"]],
    ["CMSY10", "Unavailable", false, ["date"]],
  ]);
  assert.equal(result[2].uses[0].hidden, true);
  assert.equal(result[2].uses[0].label, "Hidden paragraph");
  assert.ok(!JSON.stringify(result).includes("Private"));
  assert.equal(documentFonts(undefined, [])[0].family, "Instrument Sans");
});
