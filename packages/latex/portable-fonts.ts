import manifest from "../fonts/pinned.json" with {type:"json"};
import portableBundled from "../fonts/portable-bundled.json" with {type:"json"};
import {historicalPortableFamilies} from "../fonts/historical.ts";
import type {ResumeDraft,ResumeNode,ResumeNodeType} from "../domain/types.ts";
import {resumeRowMetrics} from "../domain/row-metrics.ts";
import {isResumeFont} from "../fonts/catalog.ts";
import {plainInlineText,richTextForNode} from "../domain/rich-text.ts";
import {roleParts,supportsDateRow} from "../domain/role-parts.ts";
import {supportsTrailingDetail,trailingDetailRuns,resolveTrailingDetailTypography} from "../domain/trailing-detail.ts";
export type PortableFont = { family:string; regular:string; bold:string; italic?:string; boldItalic?:string; weights?:ReadonlyArray<{weight:number;regular:string;italic?:string}> };
export type PortableFonts = { families:PortableFont[]; files:ReadonlyArray<readonly [string,Uint8Array<ArrayBuffer>]> };
const maxSize=2_000_000;
export const maxPortableFontProjectBytes=6_000_000;
function aligned(n:number){return (n+3)&~3}
function checksum(bytes:Uint8Array){
  let sum=0;
  for(let i=0;i<bytes.length;i+=4)sum=(sum+(((bytes[i]??0)<<24)|((bytes[i+1]??0)<<16)|((bytes[i+2]??0)<<8)|(bytes[i+3]??0)))>>>0;
  return sum;
}
export async function woffToTrueType(woff:Uint8Array<ArrayBuffer>):Promise<Uint8Array<ArrayBuffer>>{
  const view=new DataView(woff.buffer,woff.byteOffset,woff.byteLength);
  if(woff.byteLength<44||view.getUint32(0)!==0x774f4646||view.getUint32(4)!==0x00010000||
      view.getUint32(8)!==woff.byteLength)throw Error("Invalid pinned TrueType WOFF");
  const n=view.getUint16(12),size=view.getUint32(16);
  if(!n||n>100||44+n*20>woff.length||size>maxSize||size<12+n*16)throw Error("Invalid WOFF size");
  const result=new Uint8Array(size),out=new DataView(result.buffer);
  out.setUint32(0,0x00010000);out.setUint16(4,n);
  const pow=2**Math.floor(Math.log2(n));out.setUint16(6,pow*16);out.setUint16(8,Math.log2(pow));out.setUint16(10,n*16-pow*16);
  let offset=12+n*16,head=-1;
  for(let i=0;i<n;i++){
    const p=44+i*20,tag=view.getUint32(p),start=view.getUint32(p+4),compressed=view.getUint32(p+8),length=view.getUint32(p+12),sum=view.getUint32(p+16);
    if(!length||compressed>length||start<44+n*20||start+compressed>woff.length||offset+aligned(length)>size)throw Error("Invalid WOFF table");
    const slice=woff.slice(start,start+compressed);
    let data:Uint8Array<ArrayBuffer>=slice;
    if(compressed!==length){
      const stream=new Blob([slice]).stream().pipeThrough(new DecompressionStream("deflate"));
      const reader=stream.getReader();const dest=new Uint8Array(length);let read=0;
      try{for(;;){const {done,value}=await reader.read();if(done)break;if(read+value.length>length)throw Error("Oversized font table");dest.set(value,read);read+=value.length;}}
      finally{await reader.cancel().catch(()=>{})}
      if(read!==length)throw Error("Truncated font table");data=dest;
    }
    if(tag===0x68656164){if(length<12)throw Error("Invalid head table");head=offset;new DataView(data.buffer).setUint32(8,0)}
    if(checksum(data)!==sum)throw Error("Pinned font table checksum mismatch");
    const d=12+i*16;out.setUint32(d,tag);out.setUint32(d+4,sum);out.setUint32(d+8,offset);out.setUint32(d+12,length);
    result.set(data,offset);offset+=aligned(length);
  }
  if(head<0||offset!==size)throw Error("Invalid reconstructed TrueType");
  out.setUint32(head+8,(0xb1b0afba-checksum(result))>>>0);
  return result;
}
// Exact OFL bytes shipped beside the integrity-pinned original faces.
const licenseNames={
  "Noto Sans": {stem:"notosans",asset:"/fonts/pinned/notosans-OFL.txt",sha256:"e2e177a32561584d4fc13aaa3cd8e53758a12910f013fe9ca125419111722029"},
  "Space Grotesk": {stem:"spacegrotesk",asset:"/fonts/pinned/spacegrotesk-OFL.txt",sha256:"18a4de52385f6b988782639d5d0cc1326e5a8c2de9a7f01d7b20d9aedcc60943"},
  Inter:{stem:"inter",...portableBundled.Inter.license},
  Raleway:{stem:"raleway",...portableBundled.Raleway.license},
  ...Object.fromEntries(Object.entries(historicalPortableFamilies).map(([family,f])=>[family,{stem:f.stem,...f.license}])),
} as const;
type PinnedFontFace={asset:string;style:string;weight:number;sha256:string;format?:"ttf"};
export function portableLicensePath(family:string):string{
 const known=Object.hasOwn(licenseNames,family)?licenseNames[family as keyof typeof licenseNames]:undefined;
 if(!known)throw Error("Unverified portable font license");
 return "fonts/"+known.stem+"-OFL.txt";
}
const allFaces:Record<string,readonly PinnedFontFace[]>={
  ...manifest,Inter:portableBundled.Inter.faces,Raleway:portableBundled.Raleway.faces,
  ...Object.fromEntries(Object.entries(historicalPortableFamilies).map(([family,f])=>[family,f.faces])),
};
async function sha256(bytes:Uint8Array<ArrayBuffer>){
 return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
}
export function portableRowFont(styleFont:string|undefined,typographyFont:string|undefined){
 return isResumeFont(typographyFont)?typographyFont:styleFont;
}
export function portableRowWeight(type:ResumeNodeType,weight?:number){
 return typeof weight==="number"&&Number.isFinite(weight)&&weight>=100&&weight<=900?weight:(resumeRowMetrics[type]??resumeRowMetrics.paragraph)[2];
}
function nearestPinnedWeight(family:string,weight:number){
 const faces=allFaces[family];
 const available=faces?.filter(face=>face.style==="normal").map(face=>face.weight)??[];
 // Follow CSS Fonts weight fallback order (also used by the PDF static-face resolver).
 const sorted=[...available].sort((a,b)=>a-b);
 if(weight>=400&&weight<=500)return sorted.find(w=>w>=weight&&w<=500)??[...sorted].reverse().find(w=>w<weight)??sorted.find(w=>w>500)??400;
 if(weight<400)return [...sorted].reverse().find(w=>w<=weight)??sorted.find(w=>w>weight)??400;
 return sorted.find(w=>w>=weight)??sorted.at(-1)??400;
}
export function portableReferencedWeights(draft:Pick<ResumeDraft,"design"|"children">){
 const used=new Map<string,Set<number>>();
 const add=(family:string|undefined,weight:number)=>{
   if(!family)return;
   if(!used.has(family))used.set(family,new Set());
   used.get(family)!.add(nearestPinnedWeight(family,weight));
 };
 add(draft.design.font,400);
 const visit=(n:ResumeNode,inheritedStyle:string|undefined,inheritedTypography:string|undefined,inheritedWeight:number|undefined)=>{
   if(n.hidden)return;
   const style=n.style?.font??inheritedStyle,typography=n.typography?.font??inheritedTypography,weight=n.typography?.weight??inheritedWeight;
   if(n.text.trim()){
     const font=portableRowFont(style,typography);
     add(font,portableRowWeight(n.type,weight));
     const runs=richTextForNode(n);
     const emp=draft.design.typography?.emphasisFont;
     if(emp&&isResumeFont(emp)&&emp!==font&&runs.some(r=>r.bold))add(emp,700);
     const trailing=supportsTrailingDetail(n.type)&&trailingDetailRuns(n.trailingDetail).length;
     if(trailing){const detail=resolveTrailingDetailTypography(n.trailingDetail?.typography);add(detail.font??font,detail.weight??portableRowWeight(n.type,weight));}
     if(!trailing&&supportsDateRow(n.type)&&roleParts(plainInlineText(runs),runs,n.dates).dates.length)add(draft.design.typography?.date?.font??font,400);
   }
   const shares=n.type==="section"||n.type==="header";
   n.children?.forEach(child=>visit(child,shares?style:inheritedStyle,shares?typography:inheritedTypography,shares?weight:inheritedWeight));
 };
 draft.children.forEach(n=>visit(n,draft.design.font,undefined,undefined));
 return used;
}
export function portableReferencedFamilies(draft:Pick<ResumeDraft,"design"|"children">){
 return [...portableReferencedWeights(draft).keys()].sort();
}
export function requestedPortableFamilies(draft:Pick<ResumeDraft,"design"|"children">){
 return portableReferencedFamilies(draft).filter(f=>Object.hasOwn(licenseNames,f));
}
export function isPortableFontAsset(path:string){
 return Object.entries(licenseNames).some(([family,{asset}])=>path===asset||
   allFaces[family].some(face=>face.asset===path));
}
export type PortableFontFetcher=(path:string,init?:RequestInit)=>Promise<Response>;
/** Read pinned local assets under the same per-file cap before allocation.
 * The URL and expected SHA originate only from the static licensed registry. */
async function boundedAsset(response:Response,limit:number):Promise<Uint8Array<ArrayBuffer>>{
 const declared=response.headers.get("content-length");
 if(declared!==null&&(!/^\d+$/u.test(declared)||Number(declared)>limit))throw Error("Pinned asset too large");
 const reader=response.body?.getReader();
 if(!reader)throw Error("Missing pinned asset body");
 const chunks:Uint8Array[]=[];let size=0;
 try{
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
     if(size>limit)throw Error("Pinned asset too large");
     chunks.push(value);
   }
 }finally{await reader.cancel().catch(()=>{})}
 if(!size)throw Error("Empty pinned asset");
 const result=new Uint8Array(size);let offset=0;
 for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}
 return result;
}
/** Historical static assets are already TrueType. Verify their exact bytes
 * first, then validate a conservative sfnt envelope without reconstructing or
 * editing hinting/outlines/name tables. This is never a user font upload. */
function pinnedStaticTrueType(bytes:Uint8Array<ArrayBuffer>):Uint8Array<ArrayBuffer>{
 if(bytes.length<12||bytes.length>maxSize)throw Error("Invalid historical TrueType size");
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const count=view.getUint16(4),directory=12+16*count;
 if(view.getUint32(0)!==0x00010000||count<1||count>100||directory>bytes.length)throw Error("Invalid historical TrueType header");
 const seen=new Map<string,{offset:number;length:number}>();
 for(let i=0;i<count;i++){
   const at=12+16*i,tag=String.fromCharCode(...bytes.subarray(at,at+4)),offset=view.getUint32(at+8),length=view.getUint32(at+12);
   if(seen.has(tag)||offset<directory||offset>bytes.length||length>bytes.length-offset)throw Error("Invalid historical TrueType table");
   seen.set(tag,{offset,length});
 }
 const ranges=[...seen.values()].filter(table=>table.length>0).sort((a,b)=>a.offset-b.offset);
 if(ranges.some((table,i)=>i>0&&ranges[i-1].offset+ranges[i-1].length>table.offset))throw Error("Overlapping historical TrueType tables");
 if(!["head","hhea","hmtx","maxp","cmap","glyf","loca","name","OS/2"].every(tag=>(seen.get(tag)?.length??0)>0))throw Error("Incomplete historical TrueType tables");
 const os2=seen.get("OS/2")!;
 if(os2.length<10||view.getUint16(os2.offset+8)!==0)throw Error("Historical TrueType embedding is restricted");
 return bytes;
}
export async function loadPortableFonts(draft:Pick<ResumeDraft,"design"|"children">,fetcher:PortableFontFetcher=fetch):Promise<PortableFonts>{
  const files:Array<readonly [string,Uint8Array<ArrayBuffer>]>=[], families:PortableFont[]=[];
  let total=0;const addFile=(path:string,data:Uint8Array<ArrayBuffer>)=>{total+=data.byteLength;if(total>maxPortableFontProjectBytes)throw Error("Licensed fonts exceed the 6 MB project limit; select fewer faces or omit fonts.");files.push([path,data]);};
  const requested=portableReferencedWeights(draft);
  for(const name of requestedPortableFamilies(draft)){
    const family=name as keyof typeof licenseNames,{stem,asset:licenseAsset,sha256:licenseHash}=licenseNames[family],faces=allFaces[family];
    const pick=async(style:string,weight:number)=>{
      const face=faces.find(f=>f.style===style&&f.weight===weight);
      if(!face)return;
      const res=await fetcher(face.asset,{signal:AbortSignal.timeout(10000)});if(!res.ok)throw Error("Could not load "+family);
      const raw=await boundedAsset(res,maxSize);
      const hash=await sha256(raw);
      if(hash!==face.sha256)throw Error("Pinned font integrity mismatch");
      const path=stem+"-"+style+"-"+weight+".ttf";
      addFile("fonts/"+path,face.format==="ttf"?pinnedStaticTrueType(raw):await woffToTrueType(raw));return path;
    };
    const regular=await pick("normal",400),bold=await pick("normal",700);
    if(!regular||!bold)throw Error("Missing pinned regular or bold font");
    const italic=await pick("italic",400),boldItalic=await pick("italic",700);
    const license=await fetcher(licenseAsset,{signal:AbortSignal.timeout(10000)});
    if(!license.ok)throw Error("Could not load redistribution license");
    const data=await boundedAsset(license,16000);
    if(await sha256(data)!==licenseHash)throw Error("Pinned license integrity mismatch");
    addFile("fonts/"+stem+"-OFL.txt",data);
    const weights:NonNullable<PortableFont["weights"]>[number][]=[];
    for(const weight of [...(requested.get(family)??[])].sort((a,b)=>a-b)){
      if(weight===400||weight===700)continue;
      const extraRegular=await pick("normal",weight),extraItalic=await pick("italic",weight);
      if(extraRegular)weights.push({weight,regular:extraRegular,italic:extraItalic});
    }
    families.push({family,regular,bold,italic,boldItalic,...(weights.length?{weights}:{})});
  }
  return {families,files};
}
export function portableFontCommand(command:"fontspec"|"setmainfont",family:string,fonts?:PortableFonts,weight=400,installedFonts=false){
 const selected=fonts?.families.find(f=>f.family===family);
 if(!selected)return "\\"+command+"{Latin Modern Roman}";
 const definition=Object.hasOwn(licenseNames,family)?licenseNames[family as keyof typeof licenseNames]:undefined;
 const stem=definition?.stem;
 if(!stem||selected.regular!==stem+"-normal-400.ttf"||selected.bold!==stem+"-normal-700.ttf"||
    (selected.italic!==undefined&&selected.italic!==stem+"-italic-400.ttf")||
    (selected.boldItalic!==undefined&&selected.boldItalic!==stem+"-italic-700.ttf"))
   throw Error("Invalid portable font path");
 const extras=selected.weights??[];
 if(extras.some(face=>!Number.isInteger(face.weight)||face.weight<100||face.weight>900||
     face.regular!==stem+"-normal-"+face.weight+".ttf"||face.italic!==undefined&&face.italic!==stem+"-italic-"+face.weight+".ttf"))
   throw Error("Invalid portable font weight path");
 const pinnedWeight=nearestPinnedWeight(family,weight);
 const weightFace=pinnedWeight===700?{regular:selected.bold,italic:selected.boldItalic}:
   extras.find(face=>face.weight===pinnedWeight)??selected;
 const options=[...(installedFonts?[]:["Path=fonts/"]),"BoldFont={"+selected.bold+"}",...(weightFace.italic?["ItalicFont={"+weightFace.italic+"}"]:[]),
  ...(selected.boldItalic?["BoldItalicFont={"+selected.boldItalic+"}"]:[]),...(!weightFace.italic?["AutoFakeSlant=0.2"]:[])];
 return "\\"+command+"["+options.join(",")+"]{"+weightFace.regular+"}";
}
