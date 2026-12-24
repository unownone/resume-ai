import registry from "./source-font-versions.json" with {type:"json"};
export type HistoricalPortableFace={asset:string;sha256:string;style:"normal"|"italic";weight:number;format:"ttf"};
export type HistoricalPortableFamily={stem:string;versionId:string;fontFamily:string;license:{asset:string;sha256:string};faces:readonly HistoricalPortableFace[]};
/** Immutable historical assets are independent of the live Google Fonts
 * family. Callers may register this distinct reviewed family key only
 * after an explicit selection; never silently substitute the default. */
const versionId="noto-sans@2.004",stem="notosans-2004",familyKey="Noto Sans (2.004)";
const faces=registry.records.filter(f=>f.versionId===versionId&&f.kind==="historical").map(f=>({asset:"/fonts/historical/"+stem+"-"+f.style+"-"+f.weight+"-"+f.sha256.slice(0,12)+".ttf",sha256:f.sha256,style:f.style as "normal"|"italic",weight:f.weight,format:"ttf" as const}));
export const historicalPortableFamilies:Readonly<Record<string,HistoricalPortableFamily>>=Object.freeze(Object.assign(Object.create(null) as Record<string,HistoricalPortableFamily>,{
 [familyKey]:{stem,versionId,fontFamily:"Noto Sans",license:{asset:"/fonts/historical/"+stem+"-OFL.txt",sha256:registry.package.licenseSha256},faces}
}));
export function historicalFamilyForVersion(versionId:string):string|undefined{
 return Object.keys(historicalPortableFamilies).find(key=>historicalPortableFamilies[key].versionId===versionId);
}
export function isHistoricalFontAsset(path:string):boolean{
 return Object.values(historicalPortableFamilies).some(f=>f.license.asset===path||f.faces.some(face=>face.asset===path));
}

/** U+2022 cmap and hmtx independently verified in the original static
 * TrueType face pinned by this exact SHA; other historical assets are not
 * presumed to contain the same glyph or advance. */
const regularBulletAdvances:Readonly<Record<string,number>>=Object.freeze({
 "89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d":.376,
});
export function historicalRegularBulletAdvanceEm(family:string):number|undefined{
 const face=historicalPortableFamilies[family]?.faces.find(f=>f.weight===400&&f.style==="normal");
 return face?regularBulletAdvances[face.sha256]:undefined;
}
