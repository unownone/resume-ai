import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {historicalReleases,historicalTemplates} from "../../packages/templates/historical-catalog.ts";
import {publishedTemplates} from "../../packages/templates/published-catalog.ts";
import {verifyHistoricalRelease,exactArtifactBytes} from "./template-history.mjs";
import {buildTemplateAssetIndex,templateDownloadResponse} from "../../server/template-download.ts";
const release=historicalReleases[0], sha=b=>createHash("sha256").update(b).digest("hex");
const read=()=>structuredClone(release.manifest);
test("exact previously deployed archive has 15 preview and 16 download files with original digest provenance",()=>{
 const bytes=verifyHistoricalRelease(release);
 assert.equal(bytes.length,31);
 assert.equal(historicalTemplates(release.manifest).length,15);
 for(const v of bytes)assert.equal(sha(v.bytes),v.asset.sha256);
 // An original immutable hash cannot silently be replaced or repinned.
 assert.throws(()=>verifyHistoricalRelease({...release,manifestSha256:"0".repeat(64)}),/evidence changed/u);
 assert.throws(()=>verifyHistoricalRelease({...release,proofSha256:"0".repeat(64)}),/evidence changed/u);
 assert.throws(()=>verifyHistoricalRelease({...release,rendererFingerprint:"0".repeat(64)}),/renderer changed/u);
 const {asset,bytes:raw}=bytes[0], changed=Buffer.from(raw);
 changed[0]^=1;
 assert.throws(()=>exactArtifactBytes(changed,asset),/digest mismatch/u);
 assert.throws(()=>exactArtifactBytes(raw.subarray(1),asset),/digest mismatch/u);
});
test("historical malformed paths, MIME or failed fidelity never enter an allowlist",()=>{
 for(const mutate of [
  h=>h.entries.single.variants.pdf.url="/template-assets/double/"+h.entries.single.variants.pdf.url.split("/").at(-1),
  h=>h.entries.single.variants.pdf.url="/template-assets/single/../../secret.pdf",
  h=>h.entries.single.variants.pdf.mime="text/html",
  h=>h.entries.single.variants.pdf.filename="../secret.pdf",
  h=>h.entries.single.variants.pdf.sha256="0".repeat(64),
  h=>h.entries.single.variants.pdf.visual.live=10,
  h=>h.entries.single.variants.pdf.visual.printed=10,
  h=>h.entries.single.variants.pdf.bytes=-1,
  h=>h.entries.single.preview[0].width=0,
  h=>h.entries.single.variants.unknown=h.entries.single.variants.pdf,
  h=>delete h.entries.single.variants.pdf,
 ]){
  const copy=read();mutate(copy);assert.throws(()=>historicalTemplates(copy));
 }
});
test("historical links remain exact after current entry is replaced, never alter catalog or permit unknown asset paths",async()=>{
 const archive=historicalTemplates(release.manifest), old=archive.find(t=>t.slug==="single").variants.pdf;
 const current=publishedTemplates().filter(t=>t.slug!=="single");
 const removedIndex=buildTemplateAssetIndex(current,archive);
 assert(!current.some(t=>t.slug==="single"));
 assert.equal(removedIndex.get(old.url).sha256,old.sha256);
 const replaced=publishedTemplates();
 const newPdf=replaced.find(t=>t.slug==="single").variants.pdf;
 assert.notEqual(newPdf.url,old.url);
 const index=buildTemplateAssetIndex(replaced,archive);
 assert.equal(index.get(newPdf.url).sha256,newPdf.sha256);
 assert.equal(index.get(old.url).sha256,old.sha256);
 const exact=verifyHistoricalRelease(release).find(v=>v.asset.url===old.url).bytes;
 let calls=0;
 const assets={fetch:async req=>{calls++;assert.equal(new URL(req.url).pathname,old.url);return new Response(req.method==="HEAD"?null:exact)}};
 const res=await templateDownloadResponse(new Request("https://example.test"+old.url),assets,index);
 assert.equal(res.status,200);
 assert.equal(res.headers.get("content-type"),old.mime);
 assert.equal(res.headers.get("content-length"),String(old.bytes));
 assert.equal(res.headers.get("etag"),'"'+old.sha256+'"');
 assert.match(res.headers.get("content-disposition"),/attachment/u);
 assert.match(res.headers.get("cache-control"),/immutable/u);
 assert.equal(sha(Buffer.from(await res.arrayBuffer())),old.sha256);
 const head=await templateDownloadResponse(new Request("https://example.test"+old.url,{method:"HEAD"}),assets,index);
 assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);
 const missing=await templateDownloadResponse(new Request("https://example.test/template-assets/single/unknown.pdf"),assets,index);
 assert.equal(missing.status,404);assert.equal(calls,2);
 const post=await templateDownloadResponse(new Request("https://example.test"+old.url,{method:"POST"}),assets,index);
 assert.equal(post.status,405);assert.equal(calls,2);
 // The regenerated PDF has a new immutable path. Exercise a *real*
 // overlap (the unchanged preview) rather than assume old/current PDF bytes
 // are identical after a release.
 const conflicts=structuredClone(archive);
 const oldPreview=conflicts.find(t=>t.slug==="single").preview[0];
 assert.equal(publishedTemplates().find(t=>t.slug==="single").preview[0].url,oldPreview.url);
 oldPreview.bytes++;
 assert.throws(()=>buildTemplateAssetIndex(publishedTemplates(),conflicts),/Conflicting published template URL/u);
});

test("both exact deployed releases remain immutable; TeX release has 32 descriptors including font ZIP",async()=>{
 const previous=historicalReleases[0],latest=historicalReleases[1];
 assert.equal(historicalReleases.length,2);
 assert.equal(previous.commit,"93980d7977a2081594be40b1c8f2ddd5aa7e2efbd71a96d1829e4a3bbe4d647d");
 assert.equal(latest.commit,"07345e4a609f7ae4bba86ab5244281dfd8f8496ddb43006ade51ad07f648b268");
 const old=verifyHistoricalRelease(previous),current=verifyHistoricalRelease(latest);
 assert.equal(old.length,31);assert.equal(current.length,32);assert.equal(historicalTemplates(latest.manifest).length,15);
 const all=new Map();for(const row of [...old,...current]){assert.equal(sha(row.bytes),row.asset.sha256);const prior=all.get(row.asset.url);if(prior)assert.deepEqual(prior.asset,row.asset);all.set(row.asset.url,row);}
 assert.equal(all.size,47);
 const currentTemplates=historicalTemplates(latest.manifest),zip=currentTemplates.find(t=>t.slug==="single").variants['zip-fonts'];assert(zip);
 const index=buildTemplateAssetIndex([],historicalReleases.flatMap(r=>historicalTemplates(r.manifest)));
 const assets={fetch:async req=>{const row=all.get(new URL(req.url).pathname);assert(row);return new Response(req.method==='HEAD'?null:row.bytes);}};
 for(const method of ['GET','HEAD']){
  const response=await templateDownloadResponse(new Request('https://example.test'+zip.url,{method}),assets,index);
  assert.equal(response.status,200);assert.equal(response.headers.get('etag'),'"'+zip.sha256+'"');assert.equal(response.headers.get('content-length'),String(zip.bytes));assert.equal(response.headers.get('cache-control'),'public, max-age=31536000, immutable');
  const body=Buffer.from(await response.arrayBuffer());if(method==='GET')assert.equal(sha(body),zip.sha256);else assert.equal(body.length,0);
 }
});
