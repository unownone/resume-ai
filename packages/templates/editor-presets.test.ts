import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { layoutPresets } from "./index.ts";
import { presets } from "../../server/seed.ts";
import {publicTemplateExamples} from "./public-catalog.ts";
import { publishedTemplates, type PublishedTemplate } from "./published-catalog.ts";
import { editorPresetFamilies, editorPresetHref, filterEditorPresetFamilies, filterVerifiedDownloads } from "./editor-presets.ts";
const published=publishedTemplates(),families=editorPresetFamilies(published);
test("all actual built-ins appear exactly once inside 25 structural editor families",()=>{
  assert.equal(families.length,25);
  const ids=families.flatMap(f=>f.variants.map(v=>v.id));
  assert.equal(ids.length,presets.length);
  assert.equal(presets.length,layoutPresets.length+3);
  assert.equal(ids.length,127);
  assert.equal(new Set(ids).size,presets.length);
  assert.deepEqual([...ids].sort(),presets.map(p=>p.id).sort());
  const single=families.find(f=>f.slug==="single")!;
  for(const id of ["preset0","preset1","preset2"])assert(single.variants.some(v=>v.id===id));
  for(const f of families){
    assert(f.variants.some(v=>v.id===f.representativeId));
    for(const v of f.variants)assert.equal(editorPresetHref(v.id),"/resumes/new?preset="+encodeURIComponent(v.id));
  }
  assert.throws(()=>editorPresetHref("unknown"));
});
test("only verified download families have manifest previews; editor-only assets are exact synthetic captures",()=>{
  for(const f of families){
    const publishedFamily=published.find(p=>p.slug===f.slug);
    assert.equal(f.verified,!!publishedFamily);
    if(publishedFamily){assert.deepEqual(f.preview,publishedFamily.preview[0]);continue;}
    assert(f.preview.url.startsWith("/editor-preset-previews/"));
    const file=readFileSync(new URL("../../public"+f.preview.url,import.meta.url));
    assert.equal(createHash("sha256").update(file).digest("hex"),f.preview.sha256);
    assert.equal(file.readUInt32BE(16),f.preview.width);
    assert.equal(file.readUInt32BE(20),f.preview.height);
  }
  assert.equal(filterEditorPresetFamilies(families,"",[],true).length,published.filter(p=>!p.exampleOf).length);
});
test("search searches actual variant names and IDs, filters combine, no hidden unverified downloads",()=>{
  assert(filterEditorPresetFamilies(families,"Senior Web Developer",[]).some(f=>f.variants.some(v=>v.id==="preset-senior-web-developer")));
  assert(filterEditorPresetFamilies(families,"preset-esthetician",[]).some(f=>f.slug==="left-photo"));
  // The published library now contains all 25 families. Model a withheld
  // verification entry explicitly, rather than assuming a specific family
  // will remain unverified forever. Both the real positive and negative
  // remain tied to an actual preset and the exact catalog filtering path.
  assert.deepEqual(filterEditorPresetFamilies(families,"preset-esthetician",[],true).map(f=>f.slug),["left-photo"]);
  const withheld=editorPresetFamilies(published.filter(p=>p.slug!=="left-photo"));
  assert(withheld.some(f=>f.slug==="left-photo"&&!f.verified&&f.preview.url.startsWith("/editor-preset-previews/")));
  assert(filterEditorPresetFamilies(withheld,"preset-esthetician",[]).some(f=>f.slug==="left-photo"));
  assert.equal(filterEditorPresetFamilies(withheld,"preset-esthetician",[],true).length,0);
  const matches=filterEditorPresetFamilies(families,"",["Student","Academic","One column"]);
  assert(matches.length>0);
  assert(matches.every(f=>f.stages.includes("Student")&&f.types.includes("Academic")&&f.layout==="One column"));
  assert.deepEqual(filterEditorPresetFamilies(families,"unmatched unlikely",[]),[]);
});

test("role example collection is separate from design families and combines search, facets and verified-only scope",()=>{
 const source=publicTemplateExamples.find(t=>t.slug==="compact-backend-engineer")!;
 const variants=published[0].variants;
 const synthetic={...source,candidateSha256:published[0].candidateSha256,preview:published[0].preview,variants} satisfies PublishedTemplate;
 // Model a verified example independently of which artifacts a release offers.
 const inventory=[...published.filter(t=>!t.exampleOf),synthetic];
 const baseFamilies=editorPresetFamilies(inventory);
 assert.equal(baseFamilies.length,25);
 assert.equal(baseFamilies.flatMap(f=>f.variants).length,127);
 assert.deepEqual(filterVerifiedDownloads(inventory,baseFamilies,"backend engineer",["Technology","Experienced"],"examples").map(p=>p.slug),[source.slug]);
 assert.equal(filterVerifiedDownloads(inventory,baseFamilies,"backend engineer",["Student"],"examples").length,0);
 assert(!filterVerifiedDownloads(inventory,baseFamilies,"",[],"styles").some(p=>p.exampleOf));
 assert.equal(filterVerifiedDownloads(inventory,baseFamilies,"",[],"all").length,26);
 assert.equal(filterVerifiedDownloads(inventory.filter(p=>p.slug!==source.slug),baseFamilies,"",[],"examples").length,0);
});
