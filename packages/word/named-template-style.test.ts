import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {create} from "fontkit";
import {unzipSync,strFromU8} from "fflate";
import {encodeResumeDocx} from "./export.ts";
import {hasNativeNamedTemplateStyle,nativeBundledTemplateFace} from "./named-template-style.ts";
import type {ResumeNode,ResumeDesign} from "../domain/types.ts";

test("named Word style resolves the exact shipped static font face via CSS weight matching",()=>{
  assert.deepEqual(nativeBundledTemplateFace("Instrument Sans",440),{family:"Instrument Sans Medium",bold:false,weight:500});
  assert.deepEqual(nativeBundledTemplateFace("Instrument Sans",300),{family:"Instrument Sans",bold:false,weight:400});
  assert.deepEqual(nativeBundledTemplateFace("Instrument Sans",720),{family:"Instrument Sans",bold:true,weight:700});
  assert.deepEqual(nativeBundledTemplateFace("Inter",300),{family:"Inter Light",bold:false,weight:300});
  assert.deepEqual(nativeBundledTemplateFace("Inter",720),{family:"Inter ExtraBold",bold:false,weight:800});
  assert.deepEqual(nativeBundledTemplateFace("Source Serif 4",640),{family:"Source Serif 4",bold:true,weight:700});
  assert.deepEqual(nativeBundledTemplateFace("Source Serif 4",500),{family:"Source Serif 4 Medium",bold:false,weight:500});
  assert.deepEqual(nativeBundledTemplateFace("Inter",400),{family:"Inter",bold:false,weight:400});
  assert.equal(nativeBundledTemplateFace("Noto Sans (2.004)",440),undefined);
  assert.equal(nativeBundledTemplateFace("Unknown",440),undefined);
  assert.equal(nativeBundledTemplateFace("Inter",Infinity),undefined);
});

test("native subfamily names match every locked browser font's actual name table",()=>{
  const require=createRequire(import.meta.url);
  const cases=[
    ["Instrument Sans","instrument-sans",[400,500,600,700]],
    ["Inter","inter",[100,200,300,400,500,600,700,800,900]],
    ["Source Serif 4","source-serif-4",[200,300,400,500,600,700,800,900]],
  ] as const;
  for(const [family,slug,weights] of cases)for(const weight of weights)for(const style of ["normal","italic"]){
    const path=require.resolve(`@fontsource/${slug}/files/${slug}-latin-${weight}-${style}.woff`);
    const actual=create(readFileSync(path));
    assert("familyName" in actual);
    const selected=nativeBundledTemplateFace(family,weight)!;
    assert.equal(selected.family,actual.familyName,path);
    assert(typeof actual.subfamilyName === "string",path);
    assert.equal(selected.bold,/Bold/.test(actual.subfamilyName),path);
  }
});

test("named styles do not reinterpret source-reviewed or decorative layouts",()=>{
  for(const layout of ["single","double","ivy","classic","timeline","ats"])assert.equal(hasNativeNamedTemplateStyle({layout}),true);
  for(const layout of ["elegant","polished","crest","creative","modern","unknown","constructor"])assert.equal(hasNativeNamedTemplateStyle({layout}),false);
  for(const key of ["flowPlan","nativeDisplayBaselines","nativeAdvanceWitnesses","nativeMixedBaselines","nativePitchWitness","nativeAuthoredRegions","nativePdfAdjacent","nativeStyledBlanks"]){
    assert.equal(hasNativeNamedTemplateStyle({layout:"single",[key]:{}}),false,key);
  }
  assert.equal(hasNativeNamedTemplateStyle({}),false);
});

const children:ResumeNode[]=[
  {id:"head",type:"header",text:"Fictional Person"},
  {id:"contact",type:"contact",text:"City · Portfolio",richText:[{text:"City · "},{text:"Portfolio",href:"https://example.com/portfolio"}]},
  {id:"section",type:"section",text:"EXPERIENCE",children:[
    {id:"body",type:"paragraph",text:"Fictional outcomes and work."},
    {id:"role",type:"role",text:"Fictional role",dates:"2020 – 2024"},
    {id:"local",type:"paragraph",text:"Explicit override.",typography:{color:"#123456",weight:400}},
    {id:"bold",type:"paragraph",text:"Strong claim.",richText:[{text:"Strong",bold:true},{text:" claim."}]},
  ]},
];
const design:ResumeDesign={layout:"single",font:"Inter",size:11,color:"#2372ae",align:"left",gap:14,margin:15,paper:"A4"};
const documentXml=(d:ResumeDesign)=>strFromU8(unzipSync(encodeResumeDocx({design:d,children}).bytes)["word/document.xml"]);

test("named DOCX requests native bundled weights and foreground ink, preserves explicit typography and links",()=>{
  const text=documentXml(design);
  const run=(needle:string)=>text.match(new RegExp('<w:r><w:rPr>([^<]*(?:<[^>]+>[^<]*)*?)</w:rPr><w:t xml:space="preserve">'+needle+'</w:t></w:r>'))?.[1]??"";
  assert.match(run("Fictional Person"),/w:ascii="Inter ExtraBold"/);
  assert.match(run("Fictional Person"),/w:color w:val="172C29"/);
  assert.match(run("Fictional outcomes and work."),/w:ascii="Inter Medium"/);
  assert.match(run("City · "),/w:color w:val="455B57"/);
  assert.match(run("Portfolio"),/w:color w:val="2372AE"/);
  assert.match(run("2020 – 2024"),/w:color w:val="455B57"/);
  assert.match(run("2020 – 2024"),/<w:i\/>/);
  assert.match(run("Explicit override."),/w:color w:val="123456"/);
  assert.match(run("Strong"),/<w:b\/>/);
  assert.match(text,/<w:hyperlink /);
});

test("ordinary and decorative source exports retain original weight and warning behavior",()=>{
  for(const d of [{...design,layout:undefined},{...design,layout:"elegant"}]){
    const text=documentXml(d);
    assert.doesNotMatch(text,/w:ascii="Inter (?:Medium|ExtraBold)"/);
    assert.match(text,/<w:b\/>/);
  }
});
