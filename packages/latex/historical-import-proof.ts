import {sha256} from "@noble/hashes/sha2.js";
import {bytesToHex} from "@noble/hashes/utils.js";
import {historicalPortableFamilies} from "../fonts/historical.ts";

const maxFontBytes=2_000_000,maxLicenseBytes=16_000;
/** Local read-only proof for already-resolved bounded TeX archive assets.
 * An exact versioned registry digest and its exact sibling license are both
 * required. Neither font bytes nor user hashes leave the parser. Cache once
 * per path so repeated face declarations cannot repeat expensive hashing. */
export function historicalZipFontProof(files:ReadonlyMap<string,Uint8Array>){
 const hashes=new Map<string,string>(),matches=new Map<string,string|undefined>();
 const hash=(path:string,limit:number)=>{
  const bytes=files.get(path);
  if(!bytes||!bytes.length||bytes.byteLength>limit)return;
  let digest=hashes.get(path);if(!digest){digest=bytesToHex(sha256(bytes));hashes.set(path,digest);}
  return digest;
 };
 return (path:string):string|undefined=>{
  if(matches.has(path))return matches.get(path);
  matches.set(path,undefined);
  if(!/\.ttf$/iu.test(path))return;
  const digest=hash(path,maxFontBytes);if(!digest)return;
  const dir=path.includes("/")?path.slice(0,path.lastIndexOf("/")+1):"";
  const candidates=Object.entries(historicalPortableFamilies).filter(([,spec])=>
    spec.faces.some(face=>face.format==="ttf"&&face.sha256===digest)&&
    hash(dir+spec.license.asset.split("/").at(-1),maxLicenseBytes)===spec.license.sha256
  );
  if(candidates.length!==1)return;
  const [family]=candidates[0];matches.set(path,family);return family;
 };
}
