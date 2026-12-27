import { IMPORT_LIMITS } from "../packages/domain/import-limits.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { operations, catalog } from "./service.ts";

const fakeDB = { prepare() { throw Error("Import staging accessed storage"); } };
const call = operations(fakeDB, "fictional-owner", "https://example.test");
const evidence = (sourceId, kind, text, extra = {}) =>
  ({ sourceId, kind, runs: [{ text }], ...extra });
const fixture = [
  evidence("name", "header", "Evan Fiction"),
  evidence("section", "experience-heading", "Work Experience", { observedFont: "Inter", page: 1 }),
  evidence("co", "employer", "Example Studio", {
    runs: [{ text: "Example Studio", link: {
      href: "https://example.org/studio", evidence: "exact-annotation-span",
    } }],
  }),
  evidence("job", "role", "Platform Engineer", { date: {
    text: "Jan 2022 – Present", basis: "separate-right-aligned-cell",
  } }),
  evidence("metric", "bullet", "Reduced latency", {
    runs: [{ text: "Reduced latency" }, { text: " by 25%.", bold: true, underline: true }],
  }),
  evidence("school", "heading", "Education"),
  evidence("degree", "paragraph", "Example University"),
];
test("stages ordered source evidence through the read-only service and returns a valid editable tree", async () => {
  assert.equal(catalog.import_stage.scope, "read");
  assert.equal(z.toJSONSchema(catalog.import_stage.inputSchema).properties.rows.maxItems,IMPORT_LIMITS.rows);
  for (const format of ["pdf", "docx", "latex"]) {
    const staged = await call("import_stage", { format, rows: fixture });
    assert.equal(staged.status, "unverified_candidate");
    assert.equal(staged.format, format);
    const [, experience, education] = staged.children;
    assert.equal(education.text, "Education");
    assert.equal(education.children[0].text, "Example University");
    assert.equal(experience.kind, "experience");
    const [company] = experience.children;
    assert.equal(company.richText[0].href, "https://example.org/studio");
    const [role] = company.children;
    assert.equal(role.text, "Platform Engineer");
    assert.equal(role.dates, "Jan 2022 – Present");
    assert.equal(role.children[0].type, "list");
    const [bullet] = role.children[0].children;
    assert.equal(bullet.type, "bullet");
    assert.equal(bullet.text, "Reduced latency by 25%.");
    assert.equal(bullet.richText[1].bold, true);
    assert.equal(bullet.richText[1].underline, true);
    assert.deepEqual(staged.provenance[1], {
      sourceId: "section", blockId: experience.id, page: 1, observedFont: "Inter",
    });
    assert.equal(staged.warnings[0].code, "observed_font_not_verified");
    assert.equal(Object.hasOwn(experience, "typography"), false);
    assert.equal(catalog.draft_save.inputSchema.safeParse({
      name: "Imported fiction", folderId: "synthetic", children: staged.children,
      design: { font: "Inter", size: 10, gap: 7, margin: 6, color: "#123456", align: "left", paper: "A4" },
    }).success, true);
  }
});

test("preserves ambiguous wording but declines unverified links and grouping, without echoing link content in warnings", async () => {
  const staged = await call("import_stage", { format: "latex", rows: [
    evidence("role", "role", "Engineer Jan 2022 – Present", { observedFont: "SKU-Font-Synthetic" }),
    evidence("date", "role", "Independent project", { date: { text: "2023–24", basis: "ambiguous" } }),
    evidence("operator", "paragraph", "\\input{not-executed}", { runs: [
      { text: "\\input{not-executed}", link: { href: "https://example.net/secret-one", evidence: "ambiguous" } },
      { text: " Unsafe", link: { href: "javascript:alert(1)", evidence: "explicit-source" } },
      { text: " Docs", link: { href: "https://example.net/docs", evidence: "explicit-source" } },
    ] }),
  ] });
  assert.equal(staged.children[0].text, "Engineer Jan 2022 – Present");
  assert.equal(staged.children[0].dates, undefined);
  assert.equal(staged.children[1].text, "Independent project 2023–24");
  const [detail] = staged.children[1].children;
  assert.deepEqual(detail.richText, [
    { text: "\\input{not-executed}" }, { text: " Unsafe" }, { text: " Docs", href: "https://example.net/docs" },
  ]);
  assert.deepEqual(staged.warnings.map((x) => x.code), [
    "observed_font_not_in_catalog", "date_unconfirmed", "role_group_unconfirmed", "date_unconfirmed", "role_group_unconfirmed",
    "link_unconfirmed", "link_unsupported",
  ]);
  assert.ok(!JSON.stringify(staged.warnings).includes("secret-one"));
  assert.ok(!JSON.stringify(staged.warnings).includes("javascript:"));
});

test("rejects raw document instructions, duplicate provenance identifiers, and oversized evidence", async () => {
  const long = (i) => evidence(`row-${i}`, "paragraph", "", {
    runs: Array.from({ length: 5 }, () => ({ text: "x".repeat(2000) })),
  });
  for (const input of [
    { format: "latex", source: "\\input{arbitrary}", rows: fixture },
    { format: "pdf", rows: [fixture[0], fixture[0]] },
    { format: "docx", rows: Array.from({ length: 11 }, (_, i) => long(i)) },
    { format: "docx", rows: Array.from({ length: IMPORT_LIMITS.rows + 1 }, (_, i) => evidence(`short-${i}`, "paragraph", "x")) },
  ]) {
    await assert.rejects(call("import_stage", input));
  }
});


test("shared row budget keeps flat and grouped dense evidence without fabricating structure",async()=>{
 const rows=Array.from({length:IMPORT_LIMITS.rows},(_,i)=>evidence("dense-"+i,"paragraph","Fictional row "+i));
 const flat=await call("import_stage",{format:"pdf",rows});
 assert.equal(flat.children.length,IMPORT_LIMITS.rows);
 assert.equal(flat.children.at(-1).text,"Fictional row "+(IMPORT_LIMITS.rows-1));
 assert.deepEqual(flat.children.map(x=>x.text),rows.map(x=>x.runs[0].text));
 const nested=await call("import_stage",{format:"pdf",rows:[evidence("section","heading","Known heading"),...rows.slice(1)]});
 assert.equal(nested.children[0].children.length,IMPORT_LIMITS.rows-1);
 const input={folderId:"f",name:"Dense",children:flat.children,design:{font:"Inter",size:10,gap:7,margin:6,color:"#123456",align:"left",paper:"A4"}};
 assert(catalog.draft_save.inputSchema.safeParse(input).success);
 assert(catalog.draft_save.inputSchema.safeParse({...input,children:nested.children}).success);
 assert(catalog.draft_verify.inputSchema.safeParse({id:"d",revision:1,expected:flat.children}).success);
});

test("stages contact rows, employer-level dates, and linked trailingDetail",async()=>{
 const staged=await call("import_stage",{format:"pdf",rows:[
   evidence("name","header","Jordan Example"),
   evidence("info","contact","GitHub · jordan@example.test",{runs:[
     {text:"GitHub",link:{href:"https://github.com/example",evidence:"exact-annotation-span"}},
     {text:" · "},
     {text:"jordan@example.test",link:{href:"mailto:jordan@example.test",evidence:"exact-annotation-span"}},
   ]}),
   evidence("work","experience-heading","Work Experience"),
   evidence("co","employer","Acme Labs",{date:{text:"Apr 2023 – Jul 2023",basis:"separate-right-aligned-cell"}}),
   evidence("job","role","Software Engineer, Intern"),
   evidence("b","bullet","Built pipelines."),
   evidence("proj","heading","Projects"),
   evidence("p1","paragraph","Sample Project",{detail:{text:"example.test",href:"https://example.test",basis:"separate-right-aligned-cell"}}),
 ]});
 assert.equal(staged.children[0].type,"header");
 assert.equal(staged.children[1].type,"contact");
 assert.equal(staged.children[1].richText[0].href,"https://github.com/example");
 const exp=staged.children[2];
 assert.equal(exp.type,"section");
 assert.equal(exp.kind,"experience");
 assert.equal(exp.children[0].type,"experience");
 assert.equal(exp.children[0].dates,"Apr 2023 – Jul 2023");
 assert.equal(exp.children[0].children[0].type,"role");
 assert.equal(exp.children[0].children[0].dates,undefined);
 const proj=staged.children[3].children[0];
 assert.deepEqual(proj.trailingDetail,{text:"example.test",href:"https://example.test"});
 assert.equal(staged.warnings.length,0);
 await assert.rejects(call("import_stage",{format:"pdf",rows:[
   evidence("p1","paragraph","Bad detail",{detail:{text:"x",href:"javascript:alert(1)",basis:"separate-right-aligned-cell"}}),
 ]}));
});
