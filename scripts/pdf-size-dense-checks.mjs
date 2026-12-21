import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {children,design} from "../test/fixtures/fidelity-resume.mjs";

const origin=new URL(process.env.BASE_URL);
assert.equal(origin.hostname,"127.0.0.1");
const dir=mkdtempSync(join(tmpdir(),"pdf-measured-types-dense-"));
const output=process.env.PDF_MEASURED_ARTIFACTS && resolve(process.env.PDF_MEASURED_ARTIFACTS);
const href="https://example.com/portfolio";
if(output) mkdirSync(output,{recursive:true});
const python=(args)=>{
  const r=spawnSync("python3",args,{encoding:"utf8",maxBuffer:8*1024*1024});
  assert.equal(r.status,0,r.stderr||String(r.error));return r.stdout;
};
async function api(key,body={}) {
  const r=await fetch(new URL("/api/"+key,origin),{method:"POST",
    headers:{Authorization:"Bearer dev","Content-Type":"application/json",Origin:origin.origin},body:JSON.stringify(body)});
  const value=await r.json();assert(r.ok,JSON.stringify(value));return value;
}
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
try {
  writeFileSync(join(dir,"fixture.json"),JSON.stringify({design,children}));
  python(["scripts/fidelity-reference.py",dir]);
  const p=await browser.newPage({viewport:{width:1440,height:1024},acceptDownloads:true});
  const staging=[],saves=[];
  p.on("request",request=>{
    if(request.url()===new URL("/api/import_stage",origin).href)staging.push(request.postDataJSON());
    if(request.url()===new URL("/api/draft_save",origin).href)saves.push(request.postDataJSON());
  });
  async function capture(useSizes) {
    const name=useSizes?"Synthetic A4 measured styles":"Synthetic A4 default styles";
    await p.goto(new URL("/resumes",origin).href);
    await p.getByRole("button",{name:"Import",exact:true}).click();
    const dialog=p.getByRole("dialog",{name:"Import resume"});
    await dialog.getByLabel("Extracted resume evidence or PDF").setInputFiles(join(dir,"reference.pdf"));
    const toggle=dialog.getByRole("checkbox",{name:"Use measured PDF text sizes"});
    await toggle.waitFor();
    assert.equal(await toggle.isChecked(),false);
    if(useSizes)await toggle.check();
    await dialog.getByLabel("Draft name").fill(name);
    await dialog.getByRole("checkbox",{name:/reviewed the candidate/i}).check();
    await dialog.getByRole("button",{name:"Create private draft",exact:true}).click();
    await p.getByRole("status").filter({hasText:"Private draft created and verified"}).waitFor();
    const found=(await api("workspace")).drafts.find(d=>d.name===name);
    assert(found?.id&&Number.isInteger(found.revision));assert.equal(found.publishedRevision??null,null);
    const ref={id:found.id,revision:found.revision};
    const {draft}=await api("resume_preview",ref);
    assert.equal(draft.revision,ref.revision);
    assert.equal(draft.children[0].text,"Alex Fidelity");
    if(useSizes)assert.equal(draft.children[0].typography?.size,24.5);
    else assert.equal(draft.children[0].typography,undefined);
    await p.goto(new URL("/resumes/"+found.id,origin).href);
    await p.getByText("Saved · Rev "+ref.revision,{exact:true}).waitFor();
    const sheets=p.locator(".preview-frame .resume-sheet");
    const title=sheets.first().getByText("Alex Fidelity",{exact:true});
    await title.waitFor();await p.evaluate(()=>document.fonts.ready);
    assert.equal(await sheets.first().getByRole("link",{name:"Portfolio",exact:true}).getAttribute("href"),href);
    const preview=await title.evaluate(el=>{
      const sheet=el.closest(".resume-sheet");const origin=sheet.getBoundingClientRect();const block=el.closest(".sheet-block");
      const style=getComputedStyle(block);const box=el.getBoundingClientRect();const pt=72/96;
      const scale=origin.width/parseFloat(getComputedStyle(sheet).width);
      return {nameSizePt:parseFloat(style.fontSize)*pt,xPt:(box.left-origin.left)*pt/scale,yPt:(box.top-origin.top)*pt/scale,
        color:style.color,font:style.fontFamily,weight:style.fontWeight};
    });
    preview.pages=await sheets.count();
    await p.getByRole("button",{name:"Export PDF",exact:true}).click();
    const link=p.getByRole("link",{name:"Download PDF"});
    await link.waitFor({timeout:90000});
    const event=p.waitForEvent("download");await link.click();
    const path=join(dir,useSizes?"opt-in.pdf":"default.pdf");
    await (await event).saveAs(path);
    assert.deepEqual((await api("resume_preview",ref)).draft,draft);
    return {draft,preview,path};
  }
  const control=await capture(false), trial=await capture(true);
  assert.equal(staging.length,2);assert.equal(saves.length,2);
  assert.deepEqual(staging[0],staging[1]);
  for(const payload of staging) assert.deepEqual(Object.keys(payload).sort(),["format","rows"]);
  for(const payload of saves) assert.deepEqual(Object.keys(payload).sort(),["children","design","folderId","name"]);
  assert.deepEqual(control.draft.design,trial.draft.design);
  const withoutType=nodes=>nodes.map(({typography,...item})=>item);
  assert.deepEqual(withoutType(control.draft.children),withoutType(trial.draft.children));
  assert(Math.abs(trial.preview.nameSizePt-24.5)<.1);
  assert.equal(control.preview.font,trial.preview.font);
  assert.equal(control.preview.color,trial.preview.color);
  assert.equal(control.preview.weight,trial.preview.weight);
  const metrics=JSON.parse(python(["-c",`
import json,sys,fitz
from PIL import Image,ImageChops
ref,control,trial=[fitz.open(path) for path in sys.argv[1:4]]
target="https://example.com/portfolio"
def measure(doc):
 p=doc[0]
 bbox=p.search_for("Alex Fidelity")[0]
 span=next(s for b in p.get_text("dict")["blocks"] for l in b.get("lines",[]) for s in l["spans"] if "Alex Fidelity" in s["text"])
 return {"pages":len(doc),"pageSizesPt":[list(page.rect)[2:] for page in doc],
  "name":{"sizePt":span["size"],"color":"#%06x"%span["color"],"font":span["font"],"xPt":bbox.x0,"yPt":bbox.y0},
  "exactLink":any(link.get("uri")==target for page in doc for link in page.get_links()),
  "educationPage":next((i+1 for i,page in enumerate(doc) if page.search_for("Education")),None)}
def raster(page):
 pix=page.get_pixmap(matrix=fitz.Matrix(96/72,96/72),alpha=False)
 return Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
def compare(other):
 results=[]
 for index in range(max(len(ref),len(other))):
  row={"page":index+1,"changedPixels":None,"pixelCount":None,"pass":False}
  if index<len(ref) and index<len(other):
   a,b=raster(ref[index]),raster(other[index])
   row.update({"sourceRaster":a.size,"exportRaster":b.size})
   if a.size==b.size:
    delta=ImageChops.difference(a,b)
    r,g,k=delta.split()
    mask=ImageChops.lighter(ImageChops.lighter(r,g),k)
    count=a.width*a.height
    changed=count-mask.histogram()[0]
    row.update({"changedPixels":changed,"pixelCount":count,"fraction":changed/count,"pass":changed/count<.1})
  results.append(row)
 return {"strictPass":all(p["pass"] for p in results),"pages":results}
s,d,m=map(measure,(ref,control,trial))
assert len(ref)==2 and s["name"]["font"]=="Inter-Bold" and s["name"]["color"]=="#000000"
assert d["exactLink"] and m["exactLink"]
assert abs(m["name"]["sizePt"]-s["name"]["sizePt"])<.15
assert abs(d["name"]["sizePt"]-s["name"]["sizePt"])>.15
assert m["name"]["font"]==d["name"]["font"] and m["name"]["color"]==d["name"]["color"]
print(json.dumps({"source":s,"default":d,"optIn":m,"sourceToDefault":compare(control),"sourceToOptIn":compare(trial)}))
`,join(dir,"reference.pdf"),control.path,trial.path]));
  const report={...metrics,defaultPreview:control.preview,optInPreview:trial.preview,
    unchangedStagedRows:staging[0].rows.length, sourceGeometryOrFileUploaded:false};
  if(output)writeFileSync(join(output,"report.json"),JSON.stringify(report,null,2));
  console.log("DENSE_PDF_SIZE_ONLY "+JSON.stringify(report));
}finally{
  await browser.close();rmSync(dir,{recursive:true,force:true});
}
