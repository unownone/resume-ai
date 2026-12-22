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
const expectedLinks=["https://example.test/projects","https://example.test/results?a=1&b=2"];
const design=(await api("workspace",{}));
const name="Fictional Canonical LaTeX ZIP";
const source=(await api("draft_save", {name,folderId:design.folders[0].id,design:{...design.templates[0].design,layout:"singlePhoto"},
  photo:"data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAGAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCCACqQ/9k=",
  children:[
    {id:"name",type:"header",text:"Avery Élan",richText:[{text:"Avery Élan",bold:true}]},
    {id:"work",type:"section",text:"Experience",children:[
      {id:"role",type:"role",text:"Platform Engineer",dates:"2020–2024",children:[
        {id:"proof-list",type:"list",text:"",listStyle:{marker:"bullet"},children:[
        {id:"proof",type:"bullet",text:"Built reports and reduced load by 30% & shipped.",richText:[
          {text:"Built "},{text:"reports",italic:true,href:expectedLinks[0]},{text:" and reduced "},
          {text:"load",href:expectedLinks[1]},{text:" by 30% & shipped."}
        ]},
        {id:"second",type:"bullet",text:"Second item in source order."}
        ]}
      ]}
    ]},
    {id:"ignore",type:"section",text:"Excluded source marker"},
  ]
})).drafts.find(item=>item.name===name);
assert(source);
const selection={id:source.id,revision:source.revision,includeImages:true,includeContact:false,sectionIds:["work"],paper:"A4"};
const archive=await api("export_latex_zip",selection);
assert.deepEqual(archive,await api("export_latex_zip",selection));
assert.equal(archive.revision,source.revision);
const zip=Buffer.from(archive.base64,"base64");
assert(zip.includes("assets/portrait.jpg"));
assert(!zip.includes("Excluded source marker"));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(new URL("/resumes",origin).href);
  await page.getByRole("button",{name:"Import",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Import resume"});
  const outbound=page.waitForRequest(r=>r.url().endsWith("/api/import_stage")&&r.method()==="POST");
  await dialog.getByLabel("Extracted resume evidence").setInputFiles({name:"portable.zip",mimeType:"application/zip",buffer:zip});
  const staged=(await outbound).postDataJSON();
  const print=JSON.stringify(staged);
  assert(staged.rows?.length,"Browser emitted data-only stage evidence");
  for (const token of ["data:image","base64","Excluded source marker","assets/portrait.jpg"]) assert(!print.includes(token),token);
  await dialog.getByText(/Graphic found; photo not automatically applied/).waitFor();
  await dialog.getByLabel("Draft name").fill("Fictional Reimported ZIP");
  await dialog.getByRole("checkbox",{name:/reviewed the candidate/i}).check();
  await dialog.getByRole("button",{name:"Create private draft"}).click();
  await page.getByRole("status").filter({hasText:"Private draft created and verified"}).waitFor();
  await page.reload();
  const ws=await api("workspace",{});
  assert.equal(ws.drafts.find(item=>item.id===source.id)?.revision,source.revision,"Source stayed unchanged");
  const imported=ws.drafts.find(item=>item.name==="Fictional Reimported ZIP");
  assert(imported);
  assert(!imported.photo,"Detected local graphic is not auto-applied");
  const {draft}=await api("resume_preview",{id:imported.id,revision:imported.revision});
  assert.equal(draft.revision,imported.revision);
  function authored(nodes) {
    return nodes.map(n=>[n.type,n.text,n.dates??null,n.type==="list"?(n.listStyle?.marker??"bullet"):null,authored(n.children??[])]);
  }
  const expected=[
    ["header","Avery Élan",null,null,[]],
    ["section","Experience",null,null,[
      ["role","Platform Engineer","2020–2024",null,[
        ["list","",null,"bullet",[
          ["bullet","Built reports and reduced load by 30% & shipped.",null,null,[]],
          ["bullet","Second item in source order.",null,null,[]],
        ]],
      ]],
    ]],
  ];
  assert.deepEqual(authored(draft.children),expected);
  const exactBullet=draft.children[1].children[0].children[0].children[0];
  assert.deepEqual(exactBullet.richText.map(r=>[r.text,r.href??null,!!r.italic]),[
    ["Built ",null,false],["reports",expectedLinks[0],true],[" and reduced ",null,false],
    ["load",expectedLinks[1],false],[" by 30% & shipped.",null,false],
  ]);
  assert.deepEqual(draft.children[0].richText.map(r=>[r.text,!!r.bold]),[["Avery Élan",true]]);
  console.log("Exact canonical header → section → role with separate date → unordered list → ordered bullets and rich runs verified from generated ZIP.");

}finally{await browser.close();}
