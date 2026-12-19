import test from "node:test";
import assert from "node:assert/strict";
import { catalog } from "../server/service.ts";

const schema = catalog.draft_save.inputSchema;
const base = { name: "Synthetic", folderId: "fixture", design: {
  font: "Inter", size: 10, gap: 7, margin: 9, align: "left", color: "#004436", paper: "A4",
} };
test("per-block tracking and spacing are bounded without losing fractional and zero values", () => {
  const withStyle = (typography) => ({ ...base, children: [{
    id: "synthetic", type: "paragraph", text: "Spacing probe", typography,
  }] });
  const typography = { letterSpacing: -.07, spaceBefore: 0, tabWidth: 96.5 };
  assert.deepEqual(schema.parse(withStyle(typography)).children[0].typography, typography);
  for (const invalid of [{ letterSpacing: -2.1 }, { letterSpacing: 6.1 }, { spaceBefore: -.1 }, { spaceBefore: 80.1 }, { tabWidth: 11.9 }, { tabWidth: 240.1 }])
    assert.equal(schema.safeParse(withStyle(invalid)).success, false);
});

test("LaTeX source emits physical spacing and size-relative tracking", async () => {
  const { latex } = await import("../packages/latex/index.ts");
  const output = latex({ design: base.design, children: [{
    id: "synthetic", type: "paragraph", text: "Spacing probe",
    typography: { size: 10, letterSpacing: -.07, spaceBefore: 0 },
  }] });
  assert.match(output, /\\vspace\{0bp\}/u);
  assert.match(output, /\\addfontfeatures\{LetterSpace=-0.7\}/u);
});
