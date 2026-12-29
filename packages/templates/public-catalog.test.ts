import assert from "node:assert/strict";
import {test} from "node:test";
import { publicTemplateCandidates as candidates, filterPublicTemplates, templateFacets } from "./public-catalog.ts";
import { layouts } from "./index.ts";
import { verifiedArtifactSafe, publishedTemplates, type VerifiedArtifact, type VerifiedEntry } from "./published-catalog.ts";
test("25 curated, distinct structural families; descriptions and suitability are authored",()=>{
 assert.equal(candidates.length,25);
 assert.equal(new Set(candidates.map(c=>layouts[c.design.layout!].family)).size,25);
 assert.equal(new Set(candidates.map(c=>c.slug)).size,25);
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
