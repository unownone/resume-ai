import assert from "node:assert/strict";
import test from "node:test";
import { resumePdfFilename } from "./pdf-filename.mjs";

test("creates a safe, readable PDF download name", () => {
  assert.equal(resumePdfFilename("Avery Example"), "Avery Example.pdf");
  assert.equal(resumePdfFilename("Résumé.pdf"), "Résumé.pdf");
  assert.equal(resumePdfFilename(""), "resume.pdf");
  assert.equal(resumePdfFilename(" Finance/Sales? "), "Finance-Sales-.pdf");
});
