import assert from "node:assert/strict";
import test from "node:test";
import { pdfTextValue } from "./pdf-text.ts";

test("expand PDF-source ligatures for selectable export text without normalizing unrelated characters", () => {
  assert.equal(pdfTextValue("ﬁve modiﬁed ﬂows, aﬃliates and ﬆaff"), "five modified flows, affiliates and staff");
  assert.equal(pdfTextValue("A–B López ₹200 Ⅳ"), "A–B López ₹200 Ⅳ");
  assert.equal(pdfTextValue("qual\u00ADity"), "quality");
});
