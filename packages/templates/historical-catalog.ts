// Previous publicly deployed artifact manifests are immutable evidence,
// not current catalog entries. Add only a published, independently verified
// release with its original exact manifest and proof bytes.
import first from "../../content/templates/history/93980d79.verified.json" with {type:"json"};
import second from "../../content/templates/history/07345e4a.verified.json" with {type:"json"};
import {publicFormats,verifiedArtifactSafe,type VerifiedEntry} from "./published-catalog.ts";
export const historicalReleases = [{
 commit:"93980d7977a2081594be40b1c8f2ddd5aa7e2efbd71a96d1829e4a3bbe4d647d",
 manifestPath:"content/templates/history/93980d79.verified.json",
 manifestSha256:"a59f8180fde07051437710f7d08c9621e4c2ce37336bc8edaecd854e27a229b6",
 proofPath:"content/templates/history/93980d79.proof.json",
 proofSha256:"c117fbe18aacbc2e13c09f1608fde05f09abc9584a24b13dfa047be99c30d5d8",
 rendererFingerprint:"1c60b4e81fdddd20204f8c646ff3ecfffa152b50d7dac0add115bbe24e180323",
 manifest:first,
},{
 commit:"07345e4a609f7ae4bba86ab5244281dfd8f8496ddb43006ade51ad07f648b268",
 manifestPath:"content/templates/history/07345e4a.verified.json",
 manifestSha256:"f8b456fe36e5353e5ebf6e5622750bc4a8271cce5230fcb2f0dfbbc138633f74",
 proofPath:"content/templates/history/07345e4a.proof.json",
 proofSha256:"ee5187b6846f5f8fef6de0f6df89f4634a574a46ec14c6a68ca9fd875325f458",
 rendererFingerprint:"90d2ce51167180fcb38562821ad6e434a624b7093b0237bedda813169a7f1da5",
 manifest:second,
}] as const;
const hash=/^[a-f0-9]{64}$/u;
const slugSafe=/^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const artifactPath=/^\/template-assets\/[a-z0-9-]+\/[a-f0-9]{64}-[a-z0-9-.]+$/u;
export type HistoricalTemplate={slug:string}&VerifiedEntry;
/** Reject the complete archive on a malformed descriptor; never silently
 * promote an unknown format or construct a URL from a request. */
export function historicalTemplates(raw:unknown):HistoricalTemplate[]{
 if(!raw||typeof raw!=="object")throw Error("Invalid historical template manifest");
 const manifest=raw as {schemaVersion:number;entries:Record<string,VerifiedEntry>};
 if(manifest.schemaVersion!==1||!manifest.entries||typeof manifest.entries!=="object"||Array.isArray(manifest.entries))throw Error("Invalid historical template manifest");
 const entries=Object.entries(manifest.entries);
 if(!entries.length)throw Error("Empty historical template release");
 return entries.map(([slug,e])=>{
  if(!slugSafe.test(slug)||!e||!hash.test(e.candidateSha256)||!Array.isArray(e.preview)||!e.preview.length||!e.variants||typeof e.variants!=="object"||Array.isArray(e.variants))throw Error("Invalid historical template "+slug);
  const pathMatches=(a:{url:string;sha256:string})=>artifactPath.test(a.url)&&a.url.startsWith("/template-assets/"+slug+"/")&&hash.test(a.sha256)&&a.url.split("/").at(-1)?.startsWith(a.sha256+"-");
  for(const p of e.preview){
   if(!p||!pathMatches(p)||!p.url.endsWith(".png")||!Number.isInteger(p.bytes)||p.bytes<=0||p.bytes>5_000_000||!Number.isInteger(p.width)||p.width<=0||!Number.isInteger(p.height)||p.height<=0)throw Error("Invalid historical preview "+slug);
  }
  const formats=Object.keys(e.variants);
  if(!formats.includes("pdf")||formats.some(f=>!publicFormats.includes(f as typeof publicFormats[number])))throw Error("Invalid historical format "+slug);
  for(const f of publicFormats){
   if(!Object.hasOwn(e.variants,f))continue;
   const a=e.variants[f];
   if(!a||!verifiedArtifactSafe(a,f)||!pathMatches(a)||a.pageCount!==e.preview.length)throw Error("Invalid historical artifact "+slug+"/"+f);
  }
  return {...e,slug};
 });
}
