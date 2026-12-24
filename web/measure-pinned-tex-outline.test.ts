import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {measurePinnedTexOutline} from "./measure-pinned-tex-outline.ts";
const font={font:"Raleway",weight:700,italic:false};
const local:typeof fetch=async(input)=>{
 if(typeof input!=="string"||!input.startsWith("/fonts/"))return new Response(null,{status:404});
 const bytes=new Uint8Array(readFileSync(new URL("../public"+input,import.meta.url)));
 return new Response(bytes);
};
test("pinned adopted static outline recovers physical unhinted glyph box, not Canvas rounding",async()=>{
 const actual=await measurePinnedTexOutline("JORDAN EXAMPLE",font,24.787,local);
 assert(actual);assert.equal(actual.ascentPt,715*24.787/1000);assert.equal(actual.descentPt,11*24.787/1000);
 assert.equal(actual.assetSha256,"98824b8cc9217c887d7be6d01a0156fb11d2938c55cd3c12baa7253ba24b262f");
 const another=await measurePinnedTexOutline("ALPHA 2026",font,18,local);assert(another&&another.ascentPt>0&&another.ascentPt<18);
});
test("unknown assets, changed bytes, markup and shaping-dependent strings give no outline witness",async()=>{
 const corrupt:typeof fetch=async()=>new Response(new Uint8Array(100));
 assert.equal(await measurePinnedTexOutline("JORDAN EXAMPLE",font,24.787,corrupt),undefined);
 assert.equal(await measurePinnedTexOutline("JORDAN EXAMPLE",{...font,font:"Unknown Font"},24.787,local),undefined);
 assert.equal(await measurePinnedTexOutline("<Name>",font,24.787,local),undefined);
 assert.equal(await measurePinnedTexOutline("fi",font,24.787,local),undefined);
});
