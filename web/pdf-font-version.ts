/** Version evidence from an already available, locally converted PDF.js
 * TrueType SFNT. Read only bounded directory/nameID5/head metadata. Never
 * returns a font payload, glyphs, names beyond the version number, or a
 * license claim. PDF.js may synthesize tables: require corroborating
 * numeric head revision and an independent original-name version record.
 * A matching source version is advisory, not proof of identical advances. */
export type PdfFontVersionEvidence={version:string;headRevisionFixed:number;evidence:"converted-sfnt-name-head"};
const MAX_BYTES=4*1024*1024,MAX_TABLES=64,MAX_RECORDS=128;
const ascii=(bytes:Uint8Array,offset:number,length:number)=>{
 let s="";for(let i=0;i<length;i++){const c=bytes[offset+i];if(c<0x20||c>0x7e)return;s+=String.fromCharCode(c);}return s;
};
function recordVersion(bytes:Uint8Array,offset:number,length:number,unicode:boolean){
 if(length<1||length>512||unicode&&length%2)return;
 let prefix="",consumed=0;
 // The remaining optional metadata strings do not need to leave this
 // local parser, and may contain other text. Only parse the ASCII version.
 for(let i=0;i<length&&prefix.length<40;i+=unicode?2:1){
  if(unicode&&bytes[offset+i]!==0)break;
  const c=bytes[offset+i+(unicode?1:0)];if(c<0x20||c>0x7e)break;
  prefix+=String.fromCharCode(c);consumed=i+(unicode?2:1);
 }
 if(prefix==="Version 0.11"&&consumed===length)return "0.11";
 const match=/^Version ([1-9][0-9]{0,2}\.[0-9]{1,6})(?:$|[ ;])/u.exec(prefix);
 if(!match||match[0]===prefix&&consumed<length&&!/[ ;]$/u.test(prefix))return;
 return match[1];
}
export function readConvertedPdfFontVersion(bytes:unknown):PdfFontVersionEvidence|undefined{
 if(!(bytes instanceof Uint8Array)||bytes.length<28||bytes.length>MAX_BYTES)return;
 try{
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  // Converted CFF/Type 1 may get a wholly synthetic head/name; refuse it.
  if(view.getUint32(0)!==0x00010000)return;
  const count=view.getUint16(4),dirEnd=12+count*16;
  if(count<2||count>MAX_TABLES||dirEnd>bytes.length)return;
  const tables=new Map<string,{offset:number;length:number}>(),ranges:{offset:number;length:number}[]=[];
  for(let i=0;i<count;i++){
   const record=12+16*i,tag=ascii(bytes,record,4),offset=view.getUint32(record+8),length=view.getUint32(record+12);
   if(!tag||tables.has(tag)||offset<dirEnd||offset%4||offset>bytes.length||length>bytes.length-offset)return;
   const value={offset,length};tables.set(tag,value);if(length)ranges.push(value);
  }
  ranges.sort((a,b)=>a.offset-b.offset);
  if(ranges.some((r,i)=>i>0&&ranges[i-1].offset+ranges[i-1].length>r.offset))return;
  const head=tables.get("head"),name=tables.get("name");
  if(!head||head.length<54||!name||name.length<6||view.getUint32(head.offset)!==0x00010000||view.getUint32(head.offset+12)!==0x5f0f3cf5)return;
  const headRevisionFixed=view.getUint32(head.offset+4),headRevision=headRevisionFixed/65536;
  if(headRevision<1||headRevision>=1000)return;
  const base=name.offset,format=view.getUint16(base),n=view.getUint16(base+2),storage=view.getUint16(base+4);
  // PDF.js's generated name table is format 0. Do not guess format 1
  // language-tag offsets or malformed name-table record boundaries.
  if(format!==0||n<1||n>MAX_RECORDS||6+12*n>name.length||storage<6+12*n||storage>name.length)return;
  const versions=new Set<string>();let windows=false;
  for(let i=0;i<n;i++){
   const r=base+6+12*i,platform=view.getUint16(r),encoding=view.getUint16(r+2),language=view.getUint16(r+4),nameId=view.getUint16(r+6),length=view.getUint16(r+8),offset=view.getUint16(r+10);
   if(offset>name.length-storage||length>name.length-storage-offset)return;
   if(nameId!==5)continue;
   const isMac=platform===1&&encoding===0&&language===0,isWindows=platform===3&&(encoding===1||encoding===10)&&language===0x0409;
   if(!isMac&&!isWindows)continue;
   const version=recordVersion(bytes,base+storage+offset,length,isWindows);
   if(!version)return;
   // PDF.js synthesizes exactly Version 0.11 for an absent Mac name,
   // even if the original Windows English name was preserved. It is
   // never itself evidence; any actual Mac version must still agree.
   if(version==="0.11"){if(isWindows)return;continue;}
   versions.add(version);windows||=isWindows;
  }
  // Require a real Windows English version and independently retained
  // head revision. An absent/synthesized Mac name is not evidence; any
  // nonsynthetic Mac version must exactly agree with Windows.
  if(!windows||versions.size!==1)return;
  const version=[...versions][0];
  if(Math.abs(Number(version)-headRevision)>1/65536)return;
  return {version,headRevisionFixed,evidence:"converted-sfnt-name-head"};
 }catch{return;}
}

export type PdfFontResourceEvidence={page:number;resourceId:string;faceName:string;version?:PdfFontVersionEvidence;glyphWidths:import("./pdf-link-segments.ts").PdfGlyphWidthWitness[]};
export function validatePdfFontResourceEvidence(value:unknown):value is PdfFontResourceEvidence{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;const v=value as PdfFontResourceEvidence;
 if(Object.keys(v).some(k=>!["page","resourceId","faceName","version","glyphWidths"].includes(k)))return false;
 if(!Number.isInteger(v.page)||v.page<1||v.page>12||typeof v.resourceId!=="string"||!/^[A-Za-z0-9_.-]{1,100}$/u.test(v.resourceId)||typeof v.faceName!=="string"||!/^[A-Za-z0-9+_. -]{1,150}$/u.test(v.faceName)||
    !Array.isArray(v.glyphWidths)||!v.glyphWidths.length||v.glyphWidths.length>256)return false;
 if(v.version!==undefined&&(!v.version||Object.keys(v.version).length!==3||v.version.evidence!=="converted-sfnt-name-head"||typeof v.version.version!=="string"||!/^[1-9][0-9]{0,2}\.[0-9]{1,6}$/u.test(v.version.version)||
    !Number.isInteger(v.version.headRevisionFixed)||Math.abs(Number(v.version.version)-v.version.headRevisionFixed/65536)>1/65536))return false;
 return v.glyphWidths.every((g,i)=>g&&Object.keys(g).length===2&&typeof g.unicode==="string"&&[...g.unicode].length===1&&/^\S$/u.test(g.unicode)&&!/[\u0000-\u001f\u007f]/u.test(g.unicode)&&Number.isFinite(g.widthEm)&&g.widthEm>0&&g.widthEm<=3&&(!i||v.glyphWidths[i-1].unicode<g.unicode));
}
