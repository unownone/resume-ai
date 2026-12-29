import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import { publicTemplateStyles as candidates,publicTemplateCandidates,publicTemplateExamples,filterPublicTemplates,templateFacets } from "./public-catalog.ts";
import { layouts,layoutPresets } from "./index.ts";
import { verifiedArtifactSafe, publishedTemplates, templateManifest, type VerifiedArtifact, type VerifiedEntry } from "./published-catalog.ts";
test("25 curated, distinct structural families; descriptions and suitability are authored",()=>{
 assert.equal(candidates.length,25);
 assert.equal(new Set(candidates.map(c=>layouts[c.design.layout!].family)).size,25);
 assert.equal(new Set(candidates.map(c=>c.slug)).size,25);
 const sha=(c:unknown)=>createHash("sha256").update(JSON.stringify(c)).digest("hex");
 for(const c of candidates)assert.equal(sha(c),templateManifest.entries[c.slug].candidateSha256,"Existing template source must remain exactly verified");
 for(const c of candidates){
  assert.match(c.slug,/^[a-z0-9-]+$/u);assert(c.description.length>=20);
  assert(c.stages.length&&c.types.length);assert.match(c.provenance,/Fictional/u);assert.match(c.rights,/Apache-2.0/u);
  assert(c.children.some(n=>n.type==="header"));assert.equal(c.design.paper,"A4");
 }
});
test("search includes role, title, type, description and style; OR within facet AND across facets",()=>{
 assert.deepEqual(filterPublicTemplates(candidates,"backend engineer",[]).map(c=>c.slug),["single"]);
 assert.equal(filterPublicTemplates(candidates,"Impossible query",[]).length,0);
 const expected=candidates.filter(c=>c.stages.some(v=>["Student","Leadership"].includes(v))&&c.layout==="One column");
 assert.deepEqual(filterPublicTemplates(candidates,"",["Student","Leadership","One column"]),expected);
 assert.deepEqual(filterPublicTemplates(candidates,"",[]),candidates);
 assert(templateFacets.some(f=>f.label==="Style"));
});
test("six owner-approved fictional role examples preserve exact content, designs, parent relation and page contract",()=>{
 const raw=JSON.parse(readFileSync(new URL("./rich-examples.json",import.meta.url),"utf8"));
 assert.equal(createHash("sha256").update(readFileSync(new URL("./rich-examples.json",import.meta.url))).digest("hex"),"294b0f66749021071458e55f7702366aa6cae6859fa7c770349c254b46aa932a");
 assert.equal(publicTemplateCandidates.length,31);
 assert.equal(new Set(publicTemplateCandidates.map(c=>c.slug)).size,31);
 assert.deepEqual(publicTemplateExamples.map(c=>c.expectedPages),[1,1,2,1,1,2]);
 for(const c of publicTemplateExamples){
  const source=raw.find((x:{slug:string})=>x.slug===c.slug);
  assert.deepEqual(c.design,source.design);assert.deepEqual(c.children,source.children);
  assert.equal(c.exampleOf,source.parentStyle);assert(candidates.some(t=>t.slug===c.exampleOf)||layoutPresets.some(p=>p.id==="preset-"+c.exampleOf));
  assert.match(c.provenance,/fictional/ui);assert.match(c.rights,/Apache-2.0/u);
  assert(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/u.test(JSON.stringify(c)));
 }
 assert.deepEqual(filterPublicTemplates(publicTemplateCandidates,"backend engineer",[]).map(c=>c.slug),["single","compact-backend-engineer"]);
});
const hash="a".repeat(64);
const file={url:"/template-assets/single/"+hash+"-single.pdf",sha256:hash,bytes:123,mime:"application/pdf",pageCount:1,visual:{live:9.99,printed:7},filename:"single.pdf"} satisfies VerifiedArtifact;
test("strict gates fail closed: both views below 10%, digest-bound URL and MIME",()=>{
 assert(verifiedArtifactSafe(file,"pdf"));
 for(const bad of [
  {...file,visual:{live:10,printed:1}},
  {...file,visual:{live:1,printed:10}},
  {...file,visual:{live:-1,printed:2}},
  {...file,visual:{live:NaN,printed:2}},
  {...file,url:"https://evil.test/"+hash+"-single.pdf"},
  {...file,url:"/template-assets/single/"+"b".repeat(64)+"-single.pdf"},
  {...file,mime:"text/html"}, {...file,filename:"../sample.pdf"},
 ]) assert(!verifiedArtifactSafe(bad,"pdf"));
});
test("unverified entries and individual failed format are never exposed",()=>{
 const preview={url:"/template-assets/single/"+hash+"-single-page-1.png",sha256:hash,bytes:123,width:595,height:842};
 const entry:VerifiedEntry={candidateSha256:hash,preview:[preview],variants:{pdf:file}};
 const published=publishedTemplates({schemaVersion:1,entries:{single:entry}});
 assert.equal(published.length,1);
 assert.deepEqual(Object.keys(published[0].variants),["pdf"]);
 assert.equal(publishedTemplates({schemaVersion:1,entries:{single:{...entry,variants:{pdf:{...file,pageCount:2}}}}}).length,0);
 assert.equal(publishedTemplates({schemaVersion:1,entries:{single:{...entry,variants:{}}}}).length,0);
});

test("example publication refuses mismatched expected page counts, withholds all unverified variants",()=>{
 const example=publicTemplateExamples.find(c=>c.slug==="classic-finance-manager")!;
 const preview={url:"/template-assets/"+example.slug+"/"+hash+"-"+example.slug+"-page-1.png",sha256:hash,bytes:123,width:794,height:1123};
 const pdf={...file,url:"/template-assets/"+example.slug+"/"+hash+"-"+example.slug+".pdf",filename:example.slug+".pdf"};
 const entry:VerifiedEntry={candidateSha256:hash,preview:[preview],variants:{pdf}};
 const manifest={schemaVersion:1,entries:{[example.slug]:entry}};
 assert.deepEqual(publishedTemplates(manifest),[]);
 const second="b".repeat(64);
 const valid={...entry,preview:[preview,{...preview,url:preview.url.replace(hash,second).replace("-page-1","-page-2"),sha256:second}],variants:{pdf:{...pdf,pageCount:2}}};
 const result=publishedTemplates({schemaVersion:1,entries:{[example.slug]:valid}});
 assert.equal(result.length,1);assert.equal(result[0].expectedPages,2);assert.deepEqual(result[0].children,example.children);assert.deepEqual(result[0].design,example.design);
 assert.deepEqual(Object.keys(result[0].variants),["pdf"]);
});
