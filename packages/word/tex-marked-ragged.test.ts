import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {modelAdoptedTexMarkedRagged,planAdoptedTexMarkedRagged} from "./tex-marked-ragged.ts";
import {verifyNativeSpaceFace} from "./native-space-planner.ts";
import {nativeAdvanceVersion} from "./native-advance.ts";
import {historicalPortableFamilies} from "../fonts/historical.ts";
const family="Noto Sans (2.004)",asset=historicalPortableFamilies[family].faces.find(f=>f.weight===400&&f.style==="normal")!;
const face=verifyNativeSpaceFace({family,weight:400,italic:false},readFileSync(new URL("../../public"+asset.asset,import.meta.url)))!;
const runs=[
 {text:"Organized six fictional analyst workshops covering spreadsheet review, plain-language reporting and responsible data handling. Maintained a ",color:"#000000"},
 {text:"mentoring notebook",href:"https://example.test/jordan/mentoring",color:"#175b83"},
 {text:" with sample questions and ",color:"#000000"},
 {text:"illustrative",underline:true,color:"#000000"},
 {text:" datasets.",color:"#000000"}
];
test("independent literal ragged geometry selects unique two-line path and both protected marks survive shared blank planner",()=>{
 const sizePt=9.9626,widthPt=510.23622,row={blockId:"fixture",blockSha256:"",font:family,sizePt,widthPt,assetSha256:face.identity.sha256,version:nativeAdvanceVersion(face)!};
 const model=modelAdoptedTexMarkedRagged(runs,sizePt,widthPt,face);assert(model);
 assert(Math.abs(model.ratio-.2998302)<.00001);assert(model.prefix.map(r=>r.text).join("").endsWith("reporting and "));
 const plan=planAdoptedTexMarkedRagged(runs,row,face);assert(plan);
 const prefixLength=model.prefix.map(r=>r.text).join("").length;let cursor=0;const prefix:typeof plan=[],suffix:typeof plan=[];
 for(const p of plan){(cursor<prefixLength?prefix:suffix).push(p);cursor+=p.run.text.length;}
 assert(prefix.some(p=>p.nativeSpacing===-1));assert(prefix.every(p=>p.nativeSpacing===undefined||p.nativeSpacing===-1&&/^[A-Za-z0-9]{2,6}$/u.test(p.run.text)));
 assert(prefix.map(p=>p.run.text).join("")===model.prefix.map(r=>r.text).join(""));
 assert.deepEqual(suffix.filter(p=>"nativeSpacing"in p).map(p=>[p.run.text,p.nativeSpacing]),[["e ",-9],["a ",-7],[" ",12],["d ",-9],["a ",-6],["g ",-9],[" w",-9],["h ",-7],["e ",-8],["s ",-9],["d ",-7],[" d",-9]]);
 assert.equal(plan.filter(p=>p.run.href).map(p=>p.run.text).join(""),"mentoring notebook");
 assert.equal(plan.filter(p=>p.run.underline).map(p=>p.run.text).join(""),"illustrative");
 assert(!modelAdoptedTexMarkedRagged(runs,sizePt,widthPt+30,face));
 assert(!modelAdoptedTexMarkedRagged(runs.map(r=>({...r,underline:false})),sizePt,widthPt,face));
 assert(!modelAdoptedTexMarkedRagged(runs.map(r=>r.href?{...r,text:"mentor-ing notebook"}:r),sizePt,widthPt,face));
 assert(!planAdoptedTexMarkedRagged(runs,{...row,assetSha256:"0".repeat(64)},face));
});


test("prefix quantization declines mixed source paint and preserves the original marked suffix",()=>{
 const sizePt=9.9626,widthPt=510.23622,row={blockId:"fixture",blockSha256:"",font:family,sizePt,widthPt,assetSha256:face.identity.sha256,version:nativeAdvanceVersion(face)!};
 const first=runs[0].text,split=first.indexOf(" ")+1;
 const mixed=[{...runs[0],text:first.slice(0,split),color:"#112233"},{...runs[0],text:first.slice(split)},...runs.slice(1)];
 const model=modelAdoptedTexMarkedRagged(mixed,sizePt,widthPt,face);assert(model);
 const plan=planAdoptedTexMarkedRagged(mixed,row,face);assert(plan);
 assert.deepEqual(plan.slice(0,model.prefix.length),model.prefix.map(run=>({run})));
 assert.equal(plan.map(p=>p.run.text).join(""),mixed.map(r=>r.text).join(""));
 assert.equal(plan.filter(p=>p.run.href).map(p=>p.run.text).join(""),"mentoring notebook");
 assert.equal(plan.filter(p=>p.run.underline).map(p=>p.run.text).join(""),"illustrative");
});
