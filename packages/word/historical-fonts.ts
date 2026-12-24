import {sha256} from "@noble/hashes/sha2.js";
import {bytesToHex} from "@noble/hashes/utils.js";
import {historicalPortableFamilies,type HistoricalPortableFamily} from "../fonts/historical.ts";

type Style="normal"|"italic";
export type HistoricalWordFace={alias:string;style:Style;weight:400|700};
export type HistoricalWordRequest={faces:HistoricalWordFace[];families:string[]};
export type HistoricalWordAssets=ReadonlyMap<string,Uint8Array>;
export const WORD_EXPORT_MAX_BYTES=1_000_000;
const xml=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[c]!);
const w="http://schemas.openxmlformats.org/wordprocessingml/2006/main",r="http://schemas.openxmlformats.org/officeDocument/2006/relationships",pr="http://schemas.openxmlformats.org/package/2006/relationships";
const content="application/vnd.openxmlformats-officedocument.wordprocessingml";
const enc=new TextEncoder(),decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const bytes=(s:string)=>enc.encode(decl+s);
export function wordHistoricalFamily(alias:string):HistoricalPortableFamily|undefined{
 return Object.hasOwn(historicalPortableFamilies,alias)?historicalPortableFamilies[alias]:undefined;
}
/** Word must request the original internal face name, never an app alias.
 * Exact version requires an independent successful font embedding. */
export function nativeWordFontName(logical:string):string{
 return wordHistoricalFamily(logical)?.fontFamily??logical;
}
export function historicalWordRequest(faces:readonly HistoricalWordFace[],families:readonly string[]):HistoricalWordRequest{
 const result:HistoricalWordFace[]=[];
 for(const face of faces){
  if(!wordHistoricalFamily(face.alias)||!["normal","italic"].includes(face.style)||![400,700].includes(face.weight))continue;
  if(!result.some(x=>x.alias===face.alias&&x.style===face.style&&x.weight===face.weight))result.push({...face});
 }
 result.sort((a,b)=>a.alias.localeCompare(b.alias)||Number(a.style==="italic")-Number(b.style==="italic")||a.weight-b.weight);
 return {faces:result,families:[...new Set(families)].sort()};
}
export function historicalWordRequirements(req:HistoricalWordRequest):{asset:string;sha256:string;kind:"font"|"license"}[]{
 const out:{asset:string;sha256:string;kind:"font"|"license"}[]=[];
 const aliases=[...new Set(req.faces.map(x=>x.alias))];
 for(const alias of aliases){
  const family=wordHistoricalFamily(alias);
  if(!family)throw Error("Unrecognized reviewed historical Word family.");
  // Two logical versions with the same native family cannot be selected
  // independently using ordinary Word font-family references. Never embed
  // one version and silently recolor the other version's style.
  if(req.families.some(other=>other!==alias&&nativeWordFontName(other)===family.fontFamily))
   throw Error("Historical Word font versions share one native family. Select one reviewed version per family before embedding.");
  out.push({...family.license,kind:"license"});
  for(const face of req.faces.filter(x=>x.alias===alias)){
   const asset=family.faces.find(f=>f.weight===face.weight&&f.style===face.style&&f.format==="ttf");
   if(!asset)throw Error("A required exact historical Word face is unavailable.");
   out.push({asset:asset.asset,sha256:asset.sha256,kind:"font"});
  }
 }
 return out;
}
/** The registry supplies exact licensed original bytes, not an extracted PDF
 * font or an arbitrary user's upload. Verify embedding permission in OS/2
 * independently, in addition to the pinned SHA-256. */
function embeddableTrueType(data:Uint8Array):boolean{
 if(data.byteLength<32||data.byteLength>2_000_000)return false;
 const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
 if(view.getUint32(0)!==0x00010000)return false;
 const count=view.getUint16(4);if(!count||count>100||12+count*16>data.length)return false;
 let os2:number|undefined;
 for(let i=0;i<count;i++){
  const at=12+i*16,tag=view.getUint32(at),offset=view.getUint32(at+8),length=view.getUint32(at+12);
  if(offset>data.length||length>data.length-offset)return false;
  if(tag===0x4f532f32){if(os2!==undefined||length<10)return false;os2=offset;}
 }
 return os2!==undefined&&view.getUint16(os2+8)===0;
}
function exact(req:{asset:string;sha256:string;kind:"font"|"license"},assets:HistoricalWordAssets):Uint8Array{
 const data=assets.get(req.asset);
 if(!(data instanceof Uint8Array)||!data.byteLength||data.byteLength>(req.kind==="font"?2_000_000:16000)||
    bytesToHex(sha256(data))!==req.sha256||
    (req.kind==="font"&&!embeddableTrueType(data)))throw Error("Historical Word font or license integrity/embedding permission mismatch.");
 return data;
}
/** Fetch only explicitly selected required assets. The existing raw DOCX cap
 * is checked on the actual compressed package by the caller, not pre-guessed
 * from a misleading base64/TTF estimate. */
export async function loadHistoricalWordAssets(req:HistoricalWordRequest,fetcher:(asset:string,init?:RequestInit)=>Promise<Response>=fetch):Promise<HistoricalWordAssets>{
 const assets=new Map<string,Uint8Array>();let total=0;
 for(const part of historicalWordRequirements(req)){
  const response=await fetcher(part.asset,{signal:AbortSignal.timeout(10_000)});
  if(!response.ok)throw Error("Could not load required licensed historical Word font.");
  const max=Math.min(part.kind==="font"?2_000_000:16000,4_000_000-total);
  const suppliedLength=response.headers.get("content-length");
  if(max<=0||!response.body||suppliedLength!==null&&(!/^\d+$/u.test(suppliedLength)||Number(suppliedLength)>max))
   throw Error("Required historical Word fonts exceed the bounded embedding preparation budget.");
  // Do not buffer an unbounded response before checking its size.
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let length=0;
  try{
   for(;;){const item=await reader.read();if(item.done)break;
    length+=item.value.byteLength;if(length>max)throw Error("Required historical Word font response exceeds its preparation limit.");
    chunks.push(item.value);
   }
  }finally{await reader.cancel().catch(()=>{});}
  const data=new Uint8Array(length);let offset=0;
  for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}
  total+=length;assets.set(part.asset,data);exact(part,assets);
 }
 return assets;
}
function obfuscated(data:Uint8Array,sha:string):{bytes:Uint8Array;key:string}{
 const id=sha.slice(0,32).toUpperCase(),key="{"+[id.slice(0,8),id.slice(8,12),id.slice(12,16),id.slice(16,20),id.slice(20)].join("-")+"}";
 const guid=Uint8Array.from(id.match(/../g)!,s=>parseInt(s,16)).reverse(),copy=Uint8Array.from(data);
 for(let i=0;i<32;i++)copy[i]^=guid[i%16];
 return {bytes:copy,key};
}
/** Add standards-compliant original font bytes and full license only for the
 * exact requested historical faces. A caller must have explicitly opted into
 * embedding; absent options, ordinary export only maps the logical name and
 * warns about receiving app substitution. */
export function addHistoricalWordParts(base:Record<string,Uint8Array>,req:HistoricalWordRequest,assets:HistoricalWordAssets):Record<string,Uint8Array>{
 const requirements=historicalWordRequirements(req);
 if(!requirements.length)return base;
 // Reject extra provided font data instead of hiding it in the package.
 if(assets.size!==requirements.length||requirements.some(p=>!assets.has(p.asset)))throw Error("Historical Word embedding requires exactly the selected faces and license.");
 for(const part of requirements)exact(part,assets);
 const out={...base},fontNodes:string[]=[],fontRels:string[]=[];let idx=0;
 const aliases=[...new Set(req.faces.map(x=>x.alias))];
 for(const alias of aliases){
  const family=wordHistoricalFamily(alias)!,embedded:string[]=[];
  const used=req.faces.filter(f=>f.alias===alias);
  for(const face of used){
   const entry=family.faces.find(f=>f.weight===face.weight&&f.style===face.style)!;
   const data=exact({...entry,kind:"font"},assets),{bytes:font,key}=obfuscated(data,entry.sha256);
   const style=face.style==="italic"?(face.weight===700?"BoldItalic":"Italic"):(face.weight===700?"Bold":"Regular");
   const name=family.stem+"-"+face.style+"-"+face.weight+".odttf",rid="rIdFont"+(++idx);
   out["word/fonts/"+name]=font;
   embedded.push(`<w:embed${style} r:id="${rid}" w:fontKey="${key}" w:subsetted="0"/>`);
   fontRels.push(`<Relationship Id="${rid}" Type="${r}/font" Target="fonts/${name}"/>`);
  }
  out["word/fonts/"+family.stem+"-OFL.txt"]=exact({...family.license,kind:"license"},assets);
  fontNodes.push(`<w:font w:name="${xml(family.fontFamily)}">${embedded.join("")}</w:font>`);
 }
 out["word/fontTable.xml"]=bytes(`<w:fonts xmlns:w="${w}" xmlns:r="${r}">${fontNodes.join("")}</w:fonts>`);
 out["word/_rels/fontTable.xml.rels"]=bytes(`<Relationships xmlns="${pr}">${fontRels.join("")}</Relationships>`);
 out["word/settings.xml"]=bytes(`<w:settings xmlns:w="${w}"><w:embedTrueTypeFonts/><w:embedSystemFonts/></w:settings>`);
 const decode=new TextDecoder();
 const ct=decode.decode(out["[Content_Types].xml"]),rels=decode.decode(out["word/_rels/document.xml.rels"]);
 if(!ct.endsWith("</Types>")||!rels.endsWith("</Relationships>"))throw Error("Invalid base Word package for historical fonts.");
 out["[Content_Types].xml"]=enc.encode(ct.replace("</Types>",`<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Default Extension="txt" ContentType="text/plain"/><Override PartName="/word/fontTable.xml" ContentType="${content}.fontTable+xml"/><Override PartName="/word/settings.xml" ContentType="${content}.settings+xml"/></Types>`));
 out["word/_rels/document.xml.rels"]=enc.encode(rels.replace("</Relationships>",`<Relationship Id="rIdHistoricalFontTable" Type="${r}/fontTable" Target="fontTable.xml"/><Relationship Id="rIdHistoricalSettings" Type="${r}/settings" Target="settings.xml"/></Relationships>`));
 return out;
}
