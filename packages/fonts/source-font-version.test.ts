import test from "node:test";
import assert from "node:assert/strict";
import registry from "./source-font-versions.json" with {type:"json"};
import {proposeSourceFontVersion,sourceFontVersionCandidates,type SourceFontFaceVersion} from "./source-font-version.ts";
const face=(id:string,name:string):SourceFontFaceVersion=>registry.records.find(f=>f.version===id&&f.postScript===name)!;
const sample=(f:ReturnType<typeof face>,text:string)=>[...text].map(unicode=>({unicode,widthEm:f.widths[String(unicode.codePointAt(0)!)]!/f.unitsPerEm}));
const metadata=(f:ReturnType<typeof face>)=>({version:f.version,headRevisionFixed:f.headRevisionFixed,evidence:"converted-sfnt-name-head" as const});
test("independent glyph advances distinguish old and current known Bold version, always requiring review",()=>{
 const old=face("2.004","NotoSans-Bold"),current=face("2.015","NotoSans-Bold");
 for(const f of [old,current]){
  const proof=proposeSourceFontVersion("NWBBCJ+NotoSans-Bold",undefined,sample(f,"ailmnrbcdh"));
  assert(proof&&proof.versionId===f.versionId&&proof.requiresReview&&proof.distinguishingGlyphs>=3);
  assert.equal(proof.basis,"unique-known-advance-signature");
 }
 assert.equal(proposeSourceFontVersion("NotoSans-Bold",metadata(current),sample(old,"ailmnrbcdh")),undefined);
 assert.equal(proposeSourceFontVersion("NotoSans-Bold",metadata(old),sample(old,"ailmnrbcdh"))?.basis,"corroborated-version-and-advances");
});
test("same-version Regular or Italic widths alone cannot establish historical identity",()=>{
 for(const n of ["NotoSans-Regular","NotoSans-Italic"]){
  const old=face("2.004",n),current=face("2.015",n),data=sample(old,"ailmnrbcdh");
  assert.deepEqual(data,sample(current,"ailmnrbcdh"));
  assert.equal(proposeSourceFontVersion(n,undefined,data),undefined);
  assert.equal(proposeSourceFontVersion(n,metadata(old),data)?.versionId,old.versionId);
  assert.equal(proposeSourceFontVersion(n,{...metadata(old),headRevisionFixed:0},data),undefined);
 }
});
test("name alone, insufficient evidence, duplicate contradictory widths and invented version are refused",()=>{
 const old=face("2.004","NotoSans-Bold"),current=face("2.015","NotoSans-Bold"),data=sample(old,"ailmnrbcdh");
 assert.equal(proposeSourceFontVersion("Unknown-NotoSans-Bold",metadata(old),data),undefined);
 assert.equal(proposeSourceFontVersion(old.postScript,metadata(old),sample(old,"aaaaaaaaaa")),undefined);
 assert.equal(proposeSourceFontVersion(old.postScript,metadata(old),[...data,...sample(current,"a")]),undefined);
 assert.equal(proposeSourceFontVersion(old.postScript,{version:"2.999",headRevisionFixed:196542,evidence:"converted-sfnt-name-head"},data),undefined);
 assert.equal(proposeSourceFontVersion(old.postScript,undefined,[...data.slice(1),{unicode:"a",widthEm:.605}]),undefined);
 assert(sourceFontVersionCandidates().every(f=>!("widths" in f)));
});
