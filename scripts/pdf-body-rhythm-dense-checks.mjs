import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {children,design,notes} from "../test/fixtures/fidelity-resume.mjs";

const origin=new URL(process.env.BASE_URL);
assert.equal(origin.hostname,"127.0.0.1");
const dir=mkdtempSync(join(tmpdir(),"pdf-measured-types-dense-"));
const output=process.env.PDF_BODY_DIAGNOSTIC_ARTIFACTS && resolve(process.env.PDF_BODY_DIAGNOSTIC_ARTIFACTS);
const href="https://example.com/portfolio";
const authoredInsetMm=6;
if(output) mkdirSync(output,{recursive:true});
const python=(args)=>{
  const r=spawnSync("python3",args,{encoding:"utf8",maxBuffer:8*1024*1024,env:{...process.env,REFERENCE_MARGIN_MM:String(authoredInsetMm)}});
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
  async function rawImport(useSizes) {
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
    return draft;
  }
  async function capture(draft,label) {
    const ref={id:draft.id,revision:draft.revision};
    await p.goto(new URL("/resumes/"+ref.id,origin).href);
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
    const path=join(dir,label+".pdf");
    await (await event).saveAs(path);
    assert.deepEqual((await api("resume_preview",ref)).draft,draft);
    return {draft,preview,path};
  }
  const control=await capture(await rawImport(false),"default"), trial=await capture(await rawImport(true),"size-only");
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
  async function authoredVariant(label,useTitle,useInset,bodyMode=0) {
    const baseline=trial.draft;
    const authoredNotes=new Set(notes);
    assert.equal(baseline.children.filter(node=>authoredNotes.has(node.text)).length,notes.length);
    const variantChildren=baseline.children.map((node,i)=>{
      if (i===0&&useTitle) return {...node,typography:{...node.typography,font:"Inter",weight:700,color:"#000000"}};
      if(bodyMode&&authoredNotes.has(node.text)) return {...node,typography:{...node.typography,font:"Inter",weight:400,color:"#000000",
       ...(bodyMode===2 ? {size:10,lineHeight:1,spaceBefore:6.96} : {})}};
      return node;
    });
    const {design:baselineDesign}=baseline;
    const variantDesign=useInset ? {...baselineDesign,margin:authoredInsetMm,
      marginTop:authoredInsetMm,marginRight:authoredInsetMm,marginBottom:authoredInsetMm,marginLeft:authoredInsetMm,
    } : baselineDesign;
    const folderId=saves[1].folderId;
    assert.equal(typeof folderId,"string");
    const created=await api("draft_save",{folderId,name:"Fictional control "+label,
      children:variantChildren,design:variantDesign});
    const saved=created.drafts.find(d=>d.name==="Fictional control "+label);
    assert(saved?.id && saved.publishedRevision==null);
    const {draft}=await api("resume_preview",{id:saved.id,revision:saved.revision});
    assert.deepEqual(draft.children,variantChildren);
    assert.deepEqual(draft.design,variantDesign);
    return capture(draft,label);
  }
  const title=await authoredVariant("size-known-title",true,false);
  const inset=await authoredVariant("size-known-inset",false,true);
  const both=await authoredVariant("size-known-title-inset",true,true);
  const body=await authoredVariant("known-title-inset-body",true,true,1);
  const rhythm=await authoredVariant("known-title-inset-body-rhythm",true,true,2);
  assert.equal(staging.length,2);assert.equal(saves.length,2); // Browser staged original bytes only; controls are fictional private drafts.
  const metrics=JSON.parse(python(["-c",`
import json,sys,fitz
from PIL import Image,ImageChops
ref,control,trial,title,inset,both,body,rhythm=[fitz.open(path) for path in sys.argv[1:9]]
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
t,i,b=map(measure,(title,inset,both))
assert all(x["exactLink"] for x in (s,d,m,t,i,b))
assert t["name"]["font"]==b["name"]["font"]=="Inter-Bold" and t["name"]["color"]==b["name"]["color"]=="#000000"
assert abs(i["name"]["xPt"]-s["name"]["xPt"])<.1 and abs(b["name"]["xPt"]-s["name"]["xPt"])<.1
assert abs(t["name"]["xPt"]-m["name"]["xPt"])<.1
def body_steps(doc):
 out=[]
 for p in doc:
  rows=[x for b in p.get_text("dict")["blocks"] for l in b.get("lines",[]) for x in l["spans"] if x["text"].startswith("Project sample ")]
  if len(rows)>1:
   out.append({"samples":len(rows),"font":rows[0]["font"],"color":"#%06x"%rows[0]["color"],"stridePt":[round(y["origin"][1]-x["origin"][1],3) for x,y in zip(rows,rows[1:])]})
 return out
print(json.dumps({"bodyObservations":{k:body_steps(v) for k,v in [("source",ref),("knownTitleInset",both),("knownBody",body),("knownRhythm",rhythm)]},"source":s,"default":d,"optIn":m,"knownTitle":t,"knownInset":i,"bothKnown":b,
 "sourceToDefault":compare(control),"sourceToOptIn":compare(trial),"sourceToKnownTitle":compare(title),
 "sourceToKnownInset":compare(inset),"sourceToBothKnown":compare(both),"sourceToKnownBody":compare(body),"sourceToKnownRhythm":compare(rhythm)}))
`,join(dir,"reference.pdf"),control.path,trial.path,title.path,inset.path,both.path,body.path,rhythm.path]));
  const report={...metrics,defaultPreview:control.preview,optInPreview:trial.preview,
    knownTitlePreview:title.preview,knownInsetPreview:inset.preview,bothKnownPreview:both.preview,
    explicitAuthorInputs:{titleFace:"Inter",weight:700,color:"#000000",pageInsetMm:authoredInsetMm},
    unchangedStagedRows:staging[0].rows.length, sourceGeometryOrFileUploaded:false};
  if(output)writeFileSync(join(output,"report.json"),JSON.stringify(report,null,2));
  console.log("DENSE_PDF_BODY_RHYTHM "+JSON.stringify(report));
}finally{
  await browser.close();rmSync(dir,{recursive:true,force:true});
}
