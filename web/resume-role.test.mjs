import test from "node:test";
import assert from "node:assert/strict";
import { roleParts } from "./resume-role.ts";

test("render typed and legacy dates separately without changing title runs", () => {
  const typed = [{text:"Platform",bold:true},{text:" Engineer"}];
  assert.deepEqual(roleParts("Platform Engineer", typed, " 2021–2024 "), {
    title:typed,dates:[{text:"2021–2024"}],
  });
  assert.deepEqual(roleParts("Engineer | 2021–2024", [{text:"Engineer | ",bold:true},{text:"2021–2024",italic:true}]), {
    title:[{text:"Engineer",bold:true}],dates:[{text:"2021–2024",italic:true}],
  });
  const combined = [{text:"Engineer 2021–2024"}];
  assert.deepEqual(roleParts(combined[0].text, combined),{title:combined,dates:[]},
    "Do not silently reinterpret an ambiguous imported title.");
});
