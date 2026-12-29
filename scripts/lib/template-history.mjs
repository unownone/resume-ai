import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {historicalReleases,historicalTemplates} from "../../packages/templates/historical-catalog.ts";
import {validateTemplateProofForFingerprint} from "./template-proof.mjs";
const sha=b=>createHash("sha256").update(b).digest("hex");
export function exactArtifactBytes(bytes,asset){
 if(bytes.length!==asset.bytes||sha(bytes)!==asset.sha256)throw Error("Historical template artifact digest mismatch: "+asset.url);
 return bytes;
}
/** Build only the previously public, frozen hash-bound archive. This does
 * not reclassify a prior artifact as verified by the current renderer. */
export function verifyHistoricalRelease(release,root=process.cwd()){
 const manifestBytes=readFileSync(resolve(root,release.manifestPath));
 const proofBytes=readFileSync(resolve(root,release.proofPath));
 if(sha(manifestBytes)!==release.manifestSha256||sha(proofBytes)!==release.proofSha256)
  throw Error("Historical template release evidence changed: "+release.commit);
 const templates=historicalTemplates(JSON.parse(manifestBytes));
 validateTemplateProofForFingerprint(templates,JSON.parse(proofBytes),release.rendererFingerprint);
 const out=[];
 for(const t of templates)for(const asset of [...t.preview,...Object.values(t.variants)]){
  const path=resolve(root,"content/templates/history/assets",asset.url.replace(/^\/template-assets\//u,""));
  const bytes=exactArtifactBytes(readFileSync(path),asset);out.push({asset,bytes});
 }
 return out;
}
export function historicalAssetBytes(root=process.cwd()){
 return historicalReleases.flatMap(r=>verifyHistoricalRelease(r,root));
}
