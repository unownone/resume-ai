import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {historicalPortableFamilies,historicalFamilyForVersion,isHistoricalFontAsset} from "./historical.ts";
import {getGoogleFont,googleFontCatalog,resumeFontCatalog,isResumeFont,pdfSupportedFamily} from "./catalog.ts";
import {pinnedGoogleFaces} from "./pinned.ts";
import {serveGoogleFont,googleFontCssUrl} from "../../server/google-fonts.ts";
import {discoverFonts} from "../../server/font-discovery.ts";
const family="Noto Sans (2.004)",entry=historicalPortableFamilies[family];
test("historical family is a distinct selectable licensed alias; current Google Noto remains unchanged",async()=>{
 assert(isResumeFont(family)&&pdfSupportedFamily(family));assert.equal(getGoogleFont(family)?.historicalVersion,"noto-sans@2.004");
 assert(!googleFontCatalog.some(f=>f.family===family));assert(resumeFontCatalog.some(f=>f.family===family));
 assert.equal(getGoogleFont("Noto Sans")?.historicalVersion,undefined);
 assert.equal(historicalFamilyForVersion("noto-sans@2.004"),family);
 assert.equal(pinnedGoogleFaces("Noto Sans").some(f=>f.src.includes("/fonts/historical/")),false);
 assert.throws(()=>googleFontCssUrl(family));assert.deepEqual(pinnedGoogleFaces("__proto__"),[]);
 const upstream:typeof fetch=async()=>{throw Error("Unexpected upstream font lookup");};
 const request=new Request("https://example.test/api/google-font?"+new URLSearchParams({family}));
 const response=await serveGoogleFont(request,upstream);assert(response.ok);
 assert.deepEqual((await response.json()).faces,pinnedGoogleFaces(family));
 assert.equal(discoverFonts({family}).font?.source,"historical_licensed");
});
test("four exact original licensed TTF faces and unchanged redistribution notice are present",()=>{
 const sha=(path:string)=>{const bytes=readFileSync(new URL("../../public"+path,import.meta.url));return {bytes,hash:createHash("sha256").update(bytes).digest("hex")};};
 assert.equal(entry.faces.length,4);
 for(const face of entry.faces){const {bytes,hash}=sha(face.asset);assert.equal(hash,face.sha256);assert.equal(bytes.readUInt32BE(0),0x00010000);assert(bytes.length<2_000_000);assert(isHistoricalFontAsset(face.asset));}
 assert.equal(sha(entry.license.asset).hash,entry.license.sha256);assert(isHistoricalFontAsset(entry.license.asset));
 assert(!isHistoricalFontAsset("/fonts/historical/unknown.ttf"));
});

test("historical marker coverage and width are pinned to the actual original regular glyph",async()=>{
 const {historicalRegularBulletAdvanceEm}=await import("./historical.ts");
 const {create}=await import("fontkit");const face=entry.faces.find(f=>f.weight===400&&f.style==="normal")!;
 const parsed=create(readFileSync(new URL("../../public"+face.asset,import.meta.url))) as import("fontkit").Font;
 assert(parsed.hasGlyphForCodePoint(8226));assert.equal(parsed.glyphForCodePoint(8226).advanceWidth/parsed.unitsPerEm,historicalRegularBulletAdvanceEm(family));
 assert.equal(historicalRegularBulletAdvanceEm("Noto Sans"),undefined);
 assert.equal(historicalRegularBulletAdvanceEm("__proto__"),undefined);
});
