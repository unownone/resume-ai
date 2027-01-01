import assert from "node:assert/strict";
import test from "node:test";
import { hasPrivateUseText } from "./pdf-private-use.ts";
const node = { id: "n", type: "paragraph" as const, text: "• Ελληνικά · العربية" };
test("private-use markers can occur in any visible text field", () => {
  for (const text of ["\uf0b7","\u{f0000}","\u{10fffd}"]) {
    for (const value of [{text}, {dates:text}, {richText:[{text}]}, {trailingDetail:{text}}, {children:[{...node,text}]}]) {
      assert.equal(hasPrivateUseText([{...node,...value}]), true);
    }
  }
});
test("ignore ordinary symbols, hidden text, links and metadata", () => {
  assert.equal(hasPrivateUseText([node, {...node,hidden:true,text:"\uf0b7"},
    {...node,richText:[{text:"Site",href:"https://example.org/\uf0b7"}],provenance:"\uf0b7"}]), false);
});
