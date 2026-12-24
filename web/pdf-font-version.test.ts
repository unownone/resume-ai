import test from "node:test";
import assert from "node:assert/strict";
import {readConvertedPdfFontVersion} from "./pdf-font-version.ts";
function sfnt(mac="Version 2.004; ttfautohint (v1.8.3)",windows=mac,revision=2.004){
 const macBytes=new TextEncoder().encode(mac),winBytes=new Uint8Array(windows.length*2);
 [...windows].forEach((c,i)=>{winBytes[i*2]=c.charCodeAt(0)>>8;winBytes[i*2+1]=c.charCodeAt(0)&255;});
 const head=44,name=100,storage=30,nameLength=storage+macBytes.length+winBytes.length,data=new Uint8Array(name+nameLength),v=new DataView(data.buffer);
 v.setUint32(0,0x00010000);v.setUint16(4,2);
 data.set(new TextEncoder().encode("head"),12);v.setUint32(20,head);v.setUint32(24,54);
 data.set(new TextEncoder().encode("name"),28);v.setUint32(36,name);v.setUint32(40,nameLength);
 v.setUint32(head,0x00010000);v.setUint32(head+4,Math.round(revision*65536));v.setUint32(head+12,0x5f0f3cf5);
 v.setUint16(name+2,2);v.setUint16(name+4,storage);
 const r=name+6;v.setUint16(r,1);v.setUint16(r+6,5);v.setUint16(r+8,macBytes.length);
 const q=r+12;v.setUint16(q,3);v.setUint16(q+2,1);v.setUint16(q+4,0x0409);v.setUint16(q+6,5);v.setUint16(q+8,winBytes.length);v.setUint16(q+10,macBytes.length);
 data.set(macBytes,name+storage);data.set(winBytes,name+storage+macBytes.length);
 return {data,v,head,name};
}
test("bounded converted name and head version evidence emits only scalar metadata",()=>{
 const {data}=sfnt();assert.deepEqual(readConvertedPdfFontVersion(data),{version:"2.004",headRevisionFixed:Math.round(2.004*65536),evidence:"converted-sfnt-name-head"});
 assert.equal(readConvertedPdfFontVersion(sfnt("Version 4.026","Version 4.026",4.026).data)?.version,"4.026");
 assert.equal(readConvertedPdfFontVersion(sfnt("Version 0.11","Version 2.004",2.004).data)?.version,"2.004");
 const onlyWindows=sfnt();onlyWindows.v.setUint16(onlyWindows.name+12,1);assert.equal(readConvertedPdfFontVersion(onlyWindows.data)?.version,"2.004");
 assert.deepEqual(readConvertedPdfFontVersion(new Uint8Array(new Uint8Array(data).buffer)),readConvertedPdfFontVersion(data));
});
test("no inferred version from a contradictory or synthetic font name",()=>{
 for(const bad of [sfnt("Version 2.004","Version 2.015"),sfnt("Version 2.004","Version 2.004",2.015),sfnt("Version 0.11","Version 0.11",.11),sfnt("Version 2.004evil"),sfnt("Version 2.004Ω"),sfnt("Fake 2.004"),sfnt("Version 2.004","")])assert.equal(readConvertedPdfFontVersion(bad.data),undefined);
});
test("malformed, overlapping, oversized, missing and unsupported SFNT tables cannot manufacture evidence",()=>{
 for(const change of [
 ({v}:ReturnType<typeof sfnt>)=>v.setUint32(0,0x4f54544f),
 ({v}:ReturnType<typeof sfnt>)=>v.setUint16(4,65),
 ({v}:ReturnType<typeof sfnt>)=>v.setUint32(20,0xffffffff),
 ({v}:ReturnType<typeof sfnt>)=>v.setUint32(36,44),
 ({v,head}:ReturnType<typeof sfnt>)=>v.setUint32(head+12,0),
 ({v,name}:ReturnType<typeof sfnt>)=>v.setUint16(name,1),
 ({v,name}:ReturnType<typeof sfnt>)=>v.setUint16(name+4,6),
 ({v,name}:ReturnType<typeof sfnt>)=>v.setUint16(name+16,0xffff),
 ({v,name}:ReturnType<typeof sfnt>)=>v.setUint16(name+24,1),
 ]){const f=sfnt();change(f);assert.equal(readConvertedPdfFontVersion(f.data),undefined);}
 assert.equal(readConvertedPdfFontVersion(new Uint8Array(4*1024*1024+1)),undefined);
});
