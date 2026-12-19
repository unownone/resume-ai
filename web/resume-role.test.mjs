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

test("recover a clear date suffix from older imports without splitting title prose", () => {
  const dates = "Jan 2021 – Present";
  assert.deepEqual(roleParts("Senior Engineer " + dates, [{ text: "Senior ", bold: true }, { text: "Engineer " }, { text: dates, italic: true }]), {
    title: [{ text: "Senior ", bold: true }, { text: "Engineer" }], dates: [{ text: dates, italic: true }],
  });
  for (const text of ["Engineer  •  2021–2024", "Engineer (2021–2024)", "Engineer  2021–2024", "Engineer – 2021–2024"]) {
    assert.deepEqual(roleParts(text, [{ text }]), {
      title: [{ text: "Engineer" }], dates: [{ text: "2021–2024" }],
    });
  }
  for (const text of ["Engineer | Platform", "Engineer 2021–2024", "2021–Present", "Engineer 2021–2024 platform rollout"]) {
    assert.deepEqual(roleParts(text, [{ text }]), { title: [{ text }], dates: [] });
  }
  const text = "Engineer Jan 2021 – Present";
  assert.deepEqual(roleParts(text, [{ text }], "Jan 2021 - Present"), {
    title: [{ text: "Engineer" }], dates: [{ text: "Jan 2021 - Present" }],
  });
});
