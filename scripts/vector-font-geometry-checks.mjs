// Compare the actual downloadable vector PDF against measured editable rows.
// Synthetic strings and multiple static font families expose fractional
// advance drift without relying on the independent reference layout.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright-core";
import {openSync} from "fontkit";

const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1","localhost","[::1]"].includes(base.hostname));
const api = async (key,body) => {
  const response = await fetch(new URL("/api/"+key,base),{method:"POST",headers:{Authorization:"Bearer dev",Origin:base.origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data = await response.json(); assert(response.ok, JSON.stringify(data)); return data;
};
const samples=[
  {id:"geometry-inter", text:"Integrated fictional workflows keep documentation predictable and readable", typography:{font:"Inter",weight:440,size:10}, face:"inter/files/inter-latin-500-normal.woff"},
  {id:"geometry-serif", text:"Precise serif typography supports a distinctly editorial fictional layout", typography:{font:"Source Serif 4",weight:500,size:11}, face:"source-serif-4/files/source-serif-4-latin-500-normal.woff"},
  {id:"geometry-instrument", text:"Compact editable documentation remains legible in alternative typefaces", typography:{font:"Instrument Sans",weight:600,size:10.5},face:"instrument-sans/files/instrument-sans-latin-600-normal.woff"},
];
const inlineCases=[
  {id:"geometry-linked-space",type:"paragraph",text:"mail@example.test Portfolio",richText:[
    {text:"mail@example.test",href:"mailto:mail@example.test"},{text:" "},
    {text:"Portfolio",href:"https://example.test/portfolio"},
  ]},
  {id:"geometry-styled-space",type:"paragraph",text:"Distinct styles",richText:[
    {text:"Distinct",bold:true},{text:" "},{text:"styles",italic:true},
  ]},
  {id:"geometry-joined",type:"paragraph",text:"JoinedTokens",richText:[
    {text:"Joined",href:"https://example.test/joined"},{text:"Tokens",href:"https://example.test/tokens"},
  ]},
];
const workspace=await api("workspace",{});
const name="Fictional vector font geometry";
const state=await api("draft_save",{name,folderId:workspace.folders[0].id,design:{paper:"A4",font:"Inter",size:10,gap:6,margin:12,align:"left",color:"#222222"},children:[
  {id:"geometry-header",type:"header",text:"Fictional candidate"},
  ...samples.map(({face,...sample})=>({...sample,type:"paragraph"})),
  ...inlineCases,
]});
const draft=state.drafts.find(d=>d.name===name);
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const dir=mkdtempSync(join(tmpdir(),"resume-vector-font-"));
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  await page.goto(new URL("/resumes/"+draft.id,base).href);
  await page.getByText("Saved · Rev "+draft.revision,{exact:true}).waitFor();
  const sheet=page.locator(".preview-frame .resume-sheet").first();
  await sheet.getByText(samples[0].text,{exact:true}).waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const measured=await page.evaluate(async draft=>{
    const {capturePrintPages}=await import("/web/Preview.tsx");
    return (await capturePrintPages(draft)).flatMap(page=>page.text);
  },draft);
  await page.getByRole("button",{name:"Export",exact:true}).click();
  const download=page.waitForEvent("download",{timeout:90_000});
  const dialog=page.getByRole("dialog",{name:"Export resume"});
  await dialog.getByRole("button",{name:"Download PDF",exact:true}).click();
  const path=join(dir,"resume.pdf");
  try { await (await download).saveAs(path); }
  catch(error) { console.error(await dialog.innerText()); throw error; }
  const pdf=execFileSync("pdftotext",["-bbox-layout",path,"-"],{encoding:"utf8"});
  const lines=[...pdf.matchAll(/<line xMin="([^"]+)" yMin="([^"]+)" xMax="([^"]+)" yMax="([^"]+)">([\s\S]*?)<\/line>/gu)]
    .map(line=>({x0:Number(line[1]),y0:Number(line[2]),x1:Number(line[3]),text:[...line[5].matchAll(/<word[^>]*>([^<]+)<\/word>/gu)].map(word=>word[1]).join(" ")}));
  // Every explicit interior separator must have a measured range. Never
  // synthesize one merely because two adjacent rich runs have different links.
  for(const sample of inlineCases){
    const first=measured.findIndex(item=>item.text===sample.richText[0].text);
    assert(first>=0,sample.id);
    const run=measured.filter(item=>item.group===measured[first].group);
    assert.equal(run.map(item=>item.text).join(""),sample.text,sample.id+" measured inline text");
    if(sample.richText.length===3) {
      assert.equal(run[1].text," ");
      assert(run[1].width>0 && !run[1].href,sample.id+" separate visible unlinked space");
    }
  }
  const selectable=execFileSync("pdftotext",[path,"-"],{encoding:"utf8"});
  for(const sample of inlineCases)assert(selectable.includes(sample.text),sample.id+" exact selectable inline text");
  const annotations=execFileSync("pdfinfo",["-url",path],{encoding:"utf8"});
  for(const run of inlineCases.flatMap(sample=>sample.richText))if(run.href)
    assert(annotations.split("\n").some(line=>line.trim().endsWith(run.href)),run.href+" missing exact annotation");
  console.log("Visible spaces survive inline styles and separate links; unspaced link text remains unspaced.");
  for(const sample of samples){
    const ink=measured.find(item=>item.text===sample.text), line=lines.find(item=>item.text===sample.text);
    assert(ink&&line, "Expected one complete selectable line: "+sample.id);
    assert(Math.abs(ink.x-line.x0)<.5, "Incorrect PDF left origin: "+sample.id);
    const drift=Math.abs(ink.width-(line.x1-line.x0));
    assert(drift<.75, "Measured/PDF width drift "+drift.toFixed(3)+"pt: "+sample.id);
    // Poppler reports the exact vector font ascent box. Compare its baseline
    // against the DOM baseline measured with the zero-size inline marker.
    const font=openSync("node_modules/@fontsource/"+sample.face);
    const baselineDrift=Math.abs(line.y0+font.ascent*ink.fontSize/font.unitsPerEm-(ink.y+ink.baselineOffset));
    assert(baselineDrift<.15, "Measured/PDF baseline drift "+baselineDrift.toFixed(3)+"pt: "+sample.id);
    console.log(sample.id+": browser/PDF width drift "+drift.toFixed(3)+"pt; baseline drift "+baselineDrift.toFixed(3)+"pt");
  }
}finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
