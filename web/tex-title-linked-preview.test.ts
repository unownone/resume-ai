import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loadNativeAdvanceFace,nativeAdvanceVersion} from "../packages/word/native-advance.ts";
import {modelLiteralTitleOrLinkedPreview} from "./pdf-source-lexical-preview.ts";
import type {NativeSourceTitleAdvanceRow,NativeTexGlueRow} from "../packages/domain/flow-layout.ts";
import type {ResumeNode} from "../packages/domain/types.ts";

const font="Noto Sans (2.004)",sizePt=9.9626,fetcher=async(path:string)=>new Response(readFileSync(new URL("../public"+path,import.meta.url)));
test("literal bold title source gaps preserve title ink and separate date data",async()=>{
 const face=await loadNativeAdvanceFace({family:font,weight:700,italic:false},fetcher);assert(face);
 const text="Elm Bay Example Services Financial Analyst";
 const node={id:"role",type:"role",text,dates:"2016–2019",richText:[{text,bold:true}]} as ResumeNode;
 const shape=(s:string)=>face.font.layout(s,{},"latn",null,"ltr").positions.reduce((n,p)=>n+p.xAdvance,0)*sizePt/face.font.unitsPerEm;
 const tokens=[...text.matchAll(/[^ ]+ (?=\S)/gu)].map(m=>({start:m.index!,end:m.index!+m[0].length,sourceWidthPt:shape(m[0].slice(0,-1)),sourceAdvancePt:shape(m[0])}));
 const row:NativeSourceTitleAdvanceRow={blockId:node.id,blockSha256:"a".repeat(64),font,weight:700,italic:false,sizePt,assetSha256:face.identity.sha256,version:nativeAdvanceVersion(face)!,tailWidthPt:shape(text.slice(tokens.at(-1)!.end)),tokens};
 const model=modelLiteralTitleOrLinkedPreview(node,row,face,510,s=>shape(s)-(s===" "?0:.04));assert(model);
 assert.equal(model.title,true);assert(model.runs.every(r=>r.bold===true));assert.equal(model.runs.map(r=>r.text).join(""),text);assert.equal(node.dates,"2016–2019");
 assert.equal(modelLiteralTitleOrLinkedPreview(node,{...row,assetSha256:"0".repeat(64)},face,510,shape),undefined);
 assert.equal(modelLiteralTitleOrLinkedPreview(node,row,face,120,shape),undefined);
});
test("literal linked bullet preserves exact href and paint while correcting existing blanks",async()=>{
 const face=await loadNativeAdvanceFace({family:font,weight:400,italic:false},fetcher);assert(face);
 const richText=[{text:"Published an illustrative "},{text:"forecast methodology",href:"https://example.test/jordan?view=work",color:"#175b83"},{text:" for feedback and peer review."}],text=richText.map(r=>r.text).join("");
 const node={id:"bullet",type:"bullet",text,richText,typography:{font,size:sizePt,weight:400}} as ResumeNode;
 const shape=(s:string)=>face.font.layout(s,{},"latn",null,"ltr").positions.reduce((n,p)=>n+p.xAdvance,0)*sizePt/face.font.unitsPerEm;
 const row:NativeTexGlueRow={blockId:node.id,blockSha256:"a".repeat(64),font,weight:400,italic:false,sizePt,assetSha256:face.identity.sha256,version:nativeAdvanceVersion(face)!,widthPt:496.2885};
 const model=modelLiteralTitleOrLinkedPreview(node,row,face,row.widthPt,s=>shape(s)-(s===" "?0:.04));assert(model);
 assert.equal(model.linked,true);assert.equal(model.runs.map(r=>r.text).join(""),text);assert.equal(model.runs.filter(r=>r.href).map(r=>r.text).join(""),"forecast methodology");assert(model.runs.filter(r=>r.href).every(r=>r.color==="#175b83"));
 assert.equal(modelLiteralTitleOrLinkedPreview(node,{...row,widthPt:150},face,150,shape),undefined);
});
