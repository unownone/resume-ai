import manifest from "../fonts/pinned.json" with {type:"json"};
import type {ResumeDraft,ResumeNode} from "../domain/types.ts";
export type PortableFont = { family:string; regular:string; bold:string; italic?:string; boldItalic?:string };
export type PortableFonts = { families:PortableFont[]; files:ReadonlyArray<readonly [string,Uint8Array<ArrayBuffer>]> };
const maxSize=2_000_000;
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
const licenseNames={"Noto Sans":"notosans","Space Grotesk":"spacegrotesk"} as const;
export function requestedPortableFamilies(draft:Pick<ResumeDraft,"design"|"children">){
 const used=new Set<string>();if(draft.design.font)used.add(draft.design.font);
 if(draft.design.typography?.date?.font)used.add(draft.design.typography.date.font);
 const visit=(n:ResumeNode)=>{if(n.hidden)return;if(n.style?.font)used.add(n.style.font);if(n.typography?.font)used.add(n.typography.font);n.children?.forEach(visit)};
 draft.children.forEach(visit);return [...used].filter(f=>Object.hasOwn(licenseNames,f));
}
export async function loadPortableFonts(draft:Pick<ResumeDraft,"design"|"children">,fetcher:typeof fetch=fetch):Promise<PortableFonts>{
  const files:Array<readonly [string,Uint8Array<ArrayBuffer>]>=[], families:PortableFont[]=[];
  for(const name of requestedPortableFamilies(draft)){
    const family=name as keyof typeof licenseNames,stem=licenseNames[family],faces=manifest[family];
    const pick=async(style:string,weight:number)=>{
      const face=faces.find(f=>f.style===style&&f.weight===weight);
      if(!face)return;
      const res=await fetcher(face.asset,{signal:AbortSignal.timeout(10000)});if(!res.ok)throw Error("Could not load "+family);
      const raw=new Uint8Array(await res.arrayBuffer());if(raw.length>maxSize)throw Error("Font too large");
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),x=>x.toString(16).padStart(2,"0")).join("");
      if(hash!==face.sha256)throw Error("Pinned font integrity mismatch");
      const path=stem+"-"+style+"-"+weight+".ttf";
      files.push(["fonts/"+path,await woffToTrueType(raw)]);return path;
    };
    const regular=await pick("normal",400),bold=await pick("normal",700);
    if(!regular||!bold)throw Error("Missing pinned regular or bold font");
    const italic=await pick("italic",400),boldItalic=await pick("italic",700);
    const license=await fetcher("/fonts/pinned/"+stem+"-OFL.txt",{signal:AbortSignal.timeout(10000)});
    if(!license.ok)throw Error("Could not load redistribution license");
    const data=new Uint8Array(await license.arrayBuffer());
    if(!data.length||data.length>16000||!new TextDecoder().decode(data).includes("SIL OPEN FONT LICENSE"))throw Error("Pinned license unavailable");
    files.push(["fonts/"+stem+"-OFL.txt",data]);families.push({family,regular,bold,italic,boldItalic});
  }
  return {families,files};
}
export function portableFontCommand(command:"fontspec"|"setmainfont",family:string,fonts?:PortableFonts){
 const selected=fonts?.families.find(f=>f.family===family);
 if(!selected)return "\\"+command+"{Latin Modern Roman}";
 const paths=[selected.regular,selected.bold,selected.italic,selected.boldItalic].filter((v):v is string=>!!v);
 if(paths.some(p=>!/^(notosans|spacegrotesk)-(normal|italic)-(400|700)\.ttf$/.test(p)))throw Error("Invalid portable font path");
 const options=["Path=fonts/","BoldFont={"+selected.bold+"}",...(selected.italic?["ItalicFont={"+selected.italic+"}"]:[]),
  ...(selected.boldItalic?["BoldItalicFont={"+selected.boldItalic+"}"]:[])];
 return "\\"+command+"["+options.join(",")+"]{"+selected.regular+"}";
}
