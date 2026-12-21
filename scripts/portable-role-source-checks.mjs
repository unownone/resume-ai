// Synthetic exact-revision diagnostic: import never executes TeX or receives source assets.
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
const origin=new URL(process.env.BASE_URL||"http://127.0.0.1:5253");
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
async function api(action, args) {
  const response=await fetch(new URL("/api/"+action,origin),{method:"POST",
    headers:{Authorization:"Bearer dev","Content-Type":"application/json"},body:JSON.stringify(args)});
  const result=await response.json();
  assert(response.ok,JSON.stringify(result));
  return result;
}

const {folders,templates}=await api("workspace",{});
const name="Fictional Portable Role Date";
const source=(await api("draft_save",{name,folderId:folders[0].id,design:templates[0].design,children:[
  {id:"skills",type:"section",text:"Skills",children:[
    {id:"role",type:"role",text:"Platform Engineer",dates:"2020–2024",children:[
    {id:"proof-list",type:"list",text:"",children:[
      {id:"proof",type:"bullet",text:"Original report",richText:[{text:"Original report",bold:true,italic:true,href:"https://example.test/?a=1&b=2"}]}
    ]}
    ]}
  ]}
]})).drafts.find(d=>d.name===name);
assert(source);
const archive=await api("export_latex_zip",{id:source.id,revision:source.revision,includeContact:false});
const zip=Buffer.from(archive.base64,"base64");
const firstNameLen=zip.readUInt16LE(26), firstOffset=30+firstNameLen+zip.readUInt16LE(28);
assert.equal(zip.toString("utf8",30,30+firstNameLen),"main.tex");
const tex=zip.toString("utf8",firstOffset,firstOffset+zip.readUInt32LE(18));
assert.match(tex,/\\ResumeAISection\{Skills\}/u);
assert.match(tex,/\\ResumeAIRole\{Platform Engineer\}/u);
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  for(const revised of [false,true]){
    const wanted=revised?"Edited report":"Original report";
    const wantedDate=revised?"2021–2025":"2020–2024";
    await page.goto(new URL("/resumes",origin).href);
    await page.getByRole("button",{name:"Import",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"Import resume"});
    const artifact=revised?{name:"edited.tex",mimeType:"text/plain",buffer:Buffer.from(tex.replace("Original report",wanted).replace("2020–2024",wantedDate))}:
      {name:"export.zip",mimeType:"application/zip",buffer:zip};
    const request = page.waitForRequest(r => r.url().endsWith("/api/import_stage"),{timeout:5000}).then(r=>r.postDataJSON(),()=>null);
    await dialog.getByLabel("Extracted resume evidence").setInputFiles(artifact);
    try { await dialog.getByText("1 sections",{exact:true}).waitFor({timeout:8000}); }
    catch(error) { console.error("Dialect stage mismatch",JSON.stringify({revised,body:await dialog.innerText(),outbound:await request,main:tex})); throw error; }
    await dialog.getByLabel("Draft name").fill("Reimport: "+wanted);
    await dialog.getByRole("checkbox",{name:/reviewed the candidate/i}).check();
    await dialog.getByRole("button",{name:"Create private draft"}).click();
    await page.getByRole("status").filter({hasText:"Private draft created and verified"}).waitFor();
    await page.reload();
    const saved=(await api("workspace",{})).drafts.find(d=>d.name==="Reimport: "+wanted);
    assert(saved);
    const {draft}=await api("resume_preview",{id:saved.id,revision:saved.revision});
    assert.equal(draft.revision,saved.revision);
    assert.equal(draft.children.length,1);
    const section=draft.children[0],role=section.children?.[0],list=role?.children?.[0],bullet=list?.children?.[0];
    assert.deepEqual([role?.type,role?.text,role?.dates],["role","Platform Engineer",wantedDate]);
    assert.deepEqual([section.type,section.text,list?.type,bullet?.type,bullet?.text],["section","Skills","list","bullet",wanted]);
    assert.deepEqual(bullet.richText,[{text:wanted,bold:true,italic:true,href:"https://example.test/?a=1&b=2"}]);
    const second=await api("export_latex_zip",{id:saved.id,revision:saved.revision,includeContact:false});
    const exported=Buffer.from(second.base64,"base64");
    assert(exported.includes("\\ResumeAISection{Skills}"));
    assert(exported.includes(wanted));
    assert(exported.includes(wantedDate));
    if(revised) assert(!exported.includes("Original report"));
  }
  console.log("Exact saved ZIP and editable source change both survived real stage/save/reload/re-export as section, role/date, list and bullet with marks and link.");
} finally {await browser.close();}
