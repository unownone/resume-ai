import test from "node:test";
import assert from "node:assert/strict";
import { layoutPresets } from "../packages/templates/index.ts";
import { presets } from "../server/seed.ts";
import { builtinPreset, privateTemplates } from "./template-library.ts";
import { siteRoute } from "./routes.ts";
import { sitePage } from "../server/pages.ts";

const route = (path: string) => siteRoute(new URL(path,"https://example.test"));

test("every actual built-in variant has an immutable, exact preset entry route", () => {
  assert.equal(presets.length,127);
  for (const preset of presets) {
    assert.deepEqual(route(`/resumes/new?preset=${encodeURIComponent(preset.id)}`), {kind:"workspace",page:"Resumes",create:true,preset:preset.id});
    assert.deepEqual(builtinPreset(preset.id),preset);
  }
  assert.equal(builtinPreset("private-id"),undefined);
  for(const query of ["preset=unknown","preset=preset-single&preset=preset-double","preset=preset-single&sample=sample","preset=preset-single&template=single","sample=one&sample=two","template=single&template=double","preset=__proto__"]){
    assert.deepEqual(route(`/resumes/new?${query}`),{kind:"workspace",page:"Resumes",create:true},query);
  }
  assert.deepEqual(route("/templates/"),{kind:"workspace",page:"Templates",templateScope:"explore"});
  assert.deepEqual(route("/resumes/templates"),{kind:"workspace",page:"Templates"});
  assert.deepEqual(route("/resumes/new?template=single"),{kind:"workspace",page:"Resumes",create:true,template:"single"});
  assert.deepEqual(route("/resumes/new?sample=sample-one&from=guide"),{kind:"workspace",page:"Resumes",create:true,sample:"sample-one",from:"guide"});
});

test("private shelf holds saved designs, even a legacy customized built-in, but omits unmodified seeds", () => {
  const original = structuredClone(presets);
  assert.deepEqual(privateTemplates(original),[]);
  const seed = original[0];
  const reordered = {...seed,design:Object.fromEntries(Object.entries(seed.design).reverse()) as typeof seed.design};
  assert.deepEqual(privateTemplates([reordered]),[]);
  const changed = {...seed,design:{...seed.design,color:"#123456"}};
  const renamed = {...original[1],name:"My edited editorial"};
  const saved = {...original[2],id:"private-uuid",name:"Fictional saved design"};
  const privateRows = privateTemplates([...original.slice(3),changed,renamed,saved]);
  assert.deepEqual(privateRows,[changed,renamed,saved]);
  // Public links always choose the immutable built-in variant, never owner data.
  const variant = layoutPresets[0];
  const privateVariant = {...variant,name:"My saved variant"};
  assert.deepEqual(privateTemplates([privateVariant]),[privateVariant]);
  assert.notEqual(builtinPreset(variant.id)?.name,privateVariant.name);
  assert.deepEqual(presets,original);
});

test("private shelf route response cannot query public publication or cache workspace data", async () => {
  const response = await sitePage(new Request("https://example.test/resumes/templates"),async()=>"<!doctype html><html><head></head><body><div id=\"root\"></div></body></html>",()=>assert.fail("Private shelf queried publication"));
  assert.equal(response.status,200);
  assert.equal(response.headers.get("Cache-Control"),"no-store");
  assert.equal(response.headers.get("X-Robots-Tag"),"noindex");
});
