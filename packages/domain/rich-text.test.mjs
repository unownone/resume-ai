import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseInlineMarkdown,
  plainInlineText,
  richTextForNode,
  safeHref,
  serializeInlineMarkdown,
  sliceInlineRuns,
  validateRichText,
} from "./rich-text.ts";

test("renders legacy contact and accomplishment markup without changing content", () => {
  const raw =
    "[Portfolio](https://example.test/work_(2026)) · [Email](mailto:sample@example.test) · [Call](tel:+15550101010)";
  const runs = parseInlineMarkdown(raw);
  assert.equal(plainInlineText(runs), "Portfolio · Email · Call");
  assert.deepEqual(
    runs.filter((run) => run.href).map((run) => run.href),
    [
      "https://example.test/work_(2026)",
      "mailto:sample@example.test",
      "tel:+15550101010",
    ],
  );
  assert.deepEqual(parseInlineMarkdown("**Owned *distributed* services**"), [
    { text: "Owned ", bold: true },
    { text: "distributed", bold: true, italic: true },
    { text: " services", bold: true },
  ]);
});

test("structured marks round-trip through the text editor", () => {
  const source = [
    { text: "* ", bold: true },
    { text: "core", bold: true, italic: true, underline: true, strike: true },
    { text: " site ", italic: true, href: "https://example.test/x_(y)" },
    { text: "link", bold: true, href: "https://example.test/x_(y)" },
    { text: " C++ and a_b" },
  ];
  const restored = parseInlineMarkdown(serializeInlineMarkdown(source));
  assert.deepEqual(restored, source);
  assert.deepEqual(
    richTextForNode({ text: plainInlineText(source), richText: source }),
    source,
  );
  assert.deepEqual(
    richTextForNode({
      text: "unchanged",
      richText: [{ text: "other", bold: true }],
    }),
    [{ text: "unchanged" }],
  );
});

test("unsafe links never become clickable and unmatched punctuation is not lost", () => {
  const links = [
    "javascript:alert(1)",
    "//example.test",
    "data:text/html,h",
    "http://",
    "http://foo:pass@example.test",
    "mailto:a@example.test%0D%0A",
    "https://examp\u0000le.test",
  ];
  for (const link of links) {
    assert.equal(safeHref(link), null, link);
    assert.equal(
      parseInlineMarkdown("[untrusted](" + link + ")").some((run) => run.href),
      false,
      link,
    );
    assert.throws(
      () => validateRichText([{ text: "untrusted", href: link }], "untrusted"),
      /Unsafe/,
    );
  }
  assert.equal(
    plainInlineText(parseInlineMarkdown("Keep C++ and x_y; **incomplete")),
    "Keep C++ and x_y; **incomplete",
  );
  assert.throws(
    () => validateRichText([{ text: "extra", bold: true }], "plain"),
    /does not match/,
  );
  assert.deepEqual(validateRichText([], ""), []);
});

test("slicing for pagination preserves strong emphasis and safe link annotations", () => {
  const source = parseInlineMarkdown(
    "Before [**a long link**](https://example.test/) after",
  );
  assert.deepEqual(sliceInlineRuns(source, 9, 16), [
    { text: "long li", bold: true, href: "https://example.test/" },
  ]);
  assert.equal(
    plainInlineText(sliceInlineRuns(source, 0, 12)) +
      plainInlineText(sliceInlineRuns(source, 12)),
    plainInlineText(source),
  );
});

test("explicit inline colors roundtrip separately from links and marks without swallowing literal text",()=>{
 const runs=[
  {text:"[literal]{#112233} "},
  {text:" Colored link ",href:"https://example.test/path?a=1&b=2",color:"#175b83",bold:true},
  {text:"same href",href:"https://example.test/path?a=1&b=2",color:"#000000",italic:true},
  {text:" [nested] ",color:"#aabbcc"},
 ];
 assert.deepEqual(parseInlineMarkdown(serializeInlineMarkdown(runs)),runs);
 assert.deepEqual(validateRichText(runs,plainInlineText(runs)),runs);
 assert.equal(plainInlineText(parseInlineMarkdown("[bad]{#12}")),"[bad]{#12}");
 assert.throws(()=>validateRichText([{text:"x",color:"url(https://example.test)"}],"x"),/Invalid resume inline color/);
 assert.deepEqual(sliceInlineRuns([{text:"one two",color:"#aabbcc"}],4),[{text:"two",color:"#aabbcc"}]);
 assert.deepEqual(validateRichText([{text:"ABC",color:"#AABBCC"}],"ABC"),[{text:"ABC",color:"#aabbcc"}]);
});
test("template lock denies color edits even when editable wording stays valid",async()=>{
 const {assertResumeEdit}=await import("./resume-lock.ts");
 const before={id:"d",name:"D",folderId:"f",revision:1,lockMode:"template",design:{font:"Inter",typography:{date:{color:"#334455"}}},children:[{id:"n",type:"paragraph",text:"A",richText:[{text:"A",color:"#123456"}]}]};
 const edited=structuredClone(before);edited.children[0].text="B";edited.children[0].richText[0].text="B";
 assert.doesNotThrow(()=>assertResumeEdit(before,edited));
 edited.children[0].richText[0].color="#112233";
 assert.throws(()=>assertResumeEdit(before,edited),/Template locked/);
 const date=structuredClone(before);date.design.typography.date.color="#445566";
 assert.throws(()=>assertResumeEdit(before,date),/Template locked/);
});
test('explicit physical inline size survives editor, nested colors, marks, links and slice without changing text or lock',async()=>{
 const runs=[{text:'Normal '},{text:'Mixed',sizePt:9.96,color:'#000000'},{text:' '},{text:'Heading',sizePt:11.96,bold:true,color:'#192b3b',href:'https://example.test/heading'}];
 assert.deepEqual(parseInlineMarkdown(serializeInlineMarkdown(runs)),runs);
 assert.deepEqual(validateRichText(runs,plainInlineText(runs)),runs);
 for(const sizePt of [NaN,Infinity,0,5.99,60.01,'12'])assert.throws(()=>validateRichText([{text:'X',sizePt}],'X'),/Invalid resume inline size/);
 assert.deepEqual(sliceInlineRuns([{text:'AB',sizePt:12}],1),[{text:'B',sizePt:12}]);
 const {assertResumeEdit}=await import('./resume-lock.ts');const before={id:'d',name:'D',folderId:'f',revision:1,lockMode:'template',design:{},children:[{id:'n',type:'paragraph',text:'A',richText:[{text:'A',sizePt:12}]}]};const after=structuredClone(before);after.children[0].richText[0].sizePt=13;assert.throws(()=>assertResumeEdit(before,after),/Template locked/);
});

test("fixed inline space survives exact edited links, slices and template locks without creating isolated whitespace links",async()=>{
 const {validateRichText,serializeInlineMarkdown,parseInlineMarkdown,sliceInlineRuns}=await import("./rich-text.ts"),href="https://example.test/project";
 const plain=[{text:"Mail",href:"mailto:test@example.test"},{text:" ",spacePt:9.9626},{text:"Portfolio",href}];
 assert.deepEqual(validateRichText(plain,"Mail Portfolio"),plain);
 assert.deepEqual(parseInlineMarkdown(serializeInlineMarkdown(plain)),plain);
 const runs=[{text:"Project",href},{text:" ",spacePt:3.3,href},{text:"portfolio",href}];
 assert.deepEqual(validateRichText(runs,"Project portfolio"),runs);
 assert.deepEqual(parseInlineMarkdown(serializeInlineMarkdown(runs)),runs);
 assert.deepEqual(sliceInlineRuns(runs,7,8),[{text:" "}]);
 assert.equal(sliceInlineRuns(runs,7,12)[0].spacePt,undefined);
 for(const bad of [[runs[1]],[runs[0],runs[1]],[runs[1],runs[2]],[runs[0],runs[1],{...runs[2],href:"https://different.test"}],[{text:"Project ",href},runs[1],runs[2]],[runs[0],{...runs[1],color:"#000000"},runs[2]],[{text:"  ",spacePt:9}],[{text:" ",spacePt:0}],[{text:"x",spacePt:9}],[{text:" ",spacePt:121}]]){
  assert.throws(()=>validateRichText(bad,bad.map(r=>r.text).join("")),/inline space/i);
 }
 assert.deepEqual(parseInlineMarkdown("[[ ]{space:3.3pt}](https://example.test)"),[{text:" "}]);
 const {assertResumeEdit}=await import("./resume-lock.ts");
 const before={id:"d",name:"D",folderId:"f",revision:1,lockMode:"template",design:{},children:[{id:"n",type:"paragraph",text:"Project portfolio",richText:runs}]};
 const after=structuredClone(before);after.children[0].richText[1].spacePt=12;
 assert.throws(()=>assertResumeEdit(before,after),/Template locked/);
});
