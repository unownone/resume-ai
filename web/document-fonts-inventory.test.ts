import test from "node:test";
import assert from "node:assert/strict";
import { documentFonts } from "./document-fonts.ts";

test("the font inventory includes stored date, emphasis and trailing detail families without rendering private text", () => {
  const fonts = documentFonts("Inter", [{
    id: "hidden", type: "paragraph", text: "Hidden fictional note", hidden: true,
    trailingDetail: { text: "Hidden detail text", typography: { font: "Noto Sans" } },
  }, {
    id: "visible", type: "paragraph", text: "Visible synthetic heading",
    trailingDetail: { text: "Detail", typography: { font: "Space Grotesk" } },
  }], { date: { font: "Source Serif 4" }, emphasisFont: "Inter" });
  assert.deepEqual(fonts.map(({family, documentDefault, uses}) => [
    family, documentDefault, uses.map(({location, hidden}) => [location, hidden]),
  ]), [
    ["Inter", true, [["Bold text typography", false]]],
    ["Source Serif 4", false, [["Date typography", false]]],
    ["Noto Sans", false, [["Trailing detail typography", true]]],
    ["Space Grotesk", false, [["Trailing detail typography", false]]],
  ]);
  assert.ok(!JSON.stringify(fonts).includes("Hidden fictional note"));
  assert.ok(!JSON.stringify(fonts).includes("Hidden detail text"));
});
