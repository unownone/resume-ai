import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {publishedTemplates} from "../../packages/templates/published-catalog.ts";
import {validateTemplateProof} from "./template-proof.mjs";
const proof=JSON.parse(readFileSync(new URL("../../content/templates/validation-proof.json",import.meta.url),"utf8"));
const t=publishedTemplates();
test("every published template has exact renderer, candidate, digest and strict page evidence",()=>{
 assert(t.length>0);validateTemplateProof(t,proof);
});
test("tampered proof, threshold boundary, structure/style and renderer drift are rejected",()=>{
 const p=structuredClone(proof);p.rendererFingerprint="0".repeat(64);
 assert.throws(()=>validateTemplateProof(t,p),/renderer changed/u);
 for(const mutate of [v=>v.sha256="0".repeat(64),v=>v.live[0].changedPercent=10,v=>v.live[0].stylePassed=false,v=>v.live[0].structurePassed=false]){
  const bad=structuredClone(proof);mutate(bad.entries[t[0].slug].variants.pdf);
  assert.throws(()=>validateTemplateProof(t,bad));
 }
});
