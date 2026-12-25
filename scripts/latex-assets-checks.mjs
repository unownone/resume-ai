import { exportTrigger, exportDialog, selectFormat, setDisclosure, assertRevoked } from "./export-dialog-helpers.mjs";
import assert from "node:assert/strict";
import { chromium, devices } from "playwright-core";
import {readFileSync} from "node:fs";
import {readTexZip} from "../packages/latex/project-import.ts";
const origin=new URL(process.env.BASE_URL||"http://localhost:5284");
assert(["localhost","127.0.0.1","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const api=async(key,body)=>{
  const res=await fetch(new URL("/api/"+key,origin),{method:"POST",headers:{Authorization:"Bearer dev","Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await res.json();assert(res.ok,JSON.stringify(data));return data;
};
try{
  const workspace=await api("workspace",{});
  const design={...workspace.templates[0].design,font:"Noto Sans"};
  const saved=await api("draft_save",{name:"Licensed assets example",folderId:workspace.folders[0].id,design,children:[
    {id:"header",type:"header",text:"Fictional Name"},
    {id:"keep",type:"section",text:"Experience",children:[{id:"body",type:"paragraph",text:"Built fictional projects"}]},
    {id:"excluded",type:"section",text:"Exclude this section",children:[{id:"excludedbody",type:"paragraph",text:"Not selected",style:{font:"Space Grotesk"}}]},
  ]});
  const draft=saved.drafts.find(d=>d.name==="Licensed assets example");
  const page=await browser.newPage({...devices["iPhone 13"],defaultBrowserType:undefined,acceptDownloads:true});
  await page.goto(new URL("?draft="+draft.id,origin).href);
  await exportTrigger(page).click();
  const dialog=exportDialog(page);
  await selectFormat(dialog,"latex");
  await setDisclosure(dialog,"Customize");
  await dialog.getByRole("checkbox",{name:"Exclude this section"}).uncheck();
  const fonts=dialog.getByRole("checkbox",{name:"Include licensed fonts"});
  assert.equal(await fonts.isChecked(),false);
  await dialog.getByText(/Latin Modern fallback: Noto Sans/).waitFor();
  const download=async()=>{
    const link=dialog.getByRole("link",{name:"Download LaTeX ZIP"});
    await link.waitFor({timeout:90_000});
    const pending=page.waitForEvent("download");await link.click({noWaitAfter:true});
    return readFileSync(await (await pending).path());
  };
  const omitted=await download();
  assert.equal((await readTexZip(omitted)).has("fonts/notosans-normal-400.ttf"),false);
  const previousUrl=await dialog.getByRole("link",{name:"Download LaTeX ZIP"}).getAttribute("href");
  await fonts.check();
  await assertRevoked(page,previousUrl);
  const included=await download(),zip=await readTexZip(included);
  assert.ok(zip.has("fonts/notosans-normal-400.ttf"));
  assert.ok(zip.has("fonts/notosans-OFL.txt"));
  assert.ok([...zip.keys()].every(path=>!path.includes("spacegrotesk")));
  const server=await api("export_latex_zip",{id:draft.id,revision:draft.revision,sectionIds:["keep"],includeFonts:true});
  assert.deepEqual(Buffer.from(server.base64,"base64"),included);
  await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});
  await exportTrigger(page).click();
  await selectFormat(dialog,"latex");
  assert.equal(await fonts.isChecked(),false);
  assert.equal((await api("workspace",{})).drafts.find(d=>d.id===draft.id).revision,draft.revision);
  console.log("Mobile licensed assets opt-in: default omission, selected-family-only bundle, byte-identical REST revision, toggle invalidation and reset, no save.");
}finally{await browser.close();}
