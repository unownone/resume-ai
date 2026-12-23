import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin=new URL(process.env.BASE_URL||"http://127.0.0.1:5283");
assert(["127.0.0.1","localhost","[::1]"].includes(origin.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/chromium",args:["--no-sandbox"]});
const upload=(name,text)=>({name,mimeType:"text/plain",buffer:Buffer.from(text)});
function zip(entries){
  const local=[],central=[];let offset=0;
  for(const [name,body] of entries){
    const n=Buffer.from(name),b=Buffer.from(body);
    let crc=0xffffffff;
    for(const byte of b){crc^=byte;for(let j=0;j<8;j++)crc=(crc>>>1)^(0xedb88320&-(crc&1));}
    const l=Buffer.alloc(30),c=Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50,0);l.writeUInt16LE(20,4);l.writeUInt32LE((~crc)>>>0,14);l.writeUInt32LE(b.length,18);l.writeUInt32LE(b.length,22);l.writeUInt16LE(n.length,26);
    c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(0x0314,4);c.writeUInt16LE(20,6);c.writeUInt32LE((~crc)>>>0,16);c.writeUInt32LE(b.length,20);c.writeUInt32LE(b.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(0x80000000,38);c.writeUInt32LE(offset,42);
    local.push(l,n,b);central.push(c,n);offset+=l.length+n.length+b.length;
  }
  const dir=Buffer.concat(central),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,dir,end]);
}
try{
  const mobile=await browser.newPage({viewport:{width:320,height:850}});
  const posts=[];
  mobile.on("request",req=>{if(req.method()==="POST"&&new URL(req.url()).pathname.startsWith("/api/"))posts.push(req.url())});
  await mobile.goto(new URL("/?guest-test",origin).href);
  await mobile.getByRole("button",{name:"Import resume",exact:true}).click();
  const phone=mobile.getByRole("dialog",{name:"Import resume"});
  await phone.getByLabel("Resume file").setInputFiles(upload("main.tex",String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\section{Experience}
\input{roles}
\includegraphics{avatar.png}
\end{document}`));
  await phone.getByRole("button",{name:"Read and review"}).click();
  await phone.getByText("Blocked: Missing source content",{exact:true}).waitFor();
  assert.equal(await phone.getByRole("button",{name:"Create imported resume"}).count(),0);
  await phone.getByLabel("Add missing project files").selectOption("roles.tex");
  await phone.getByLabel("File for selected path").setInputFiles(upload("roles.tex",String.raw`\textbf{Fictional Engineer}
\par
\begin{itemize}
\item Kept this line.
\item Omit this line.
\end{itemize}`));
  await phone.getByRole("button",{name:"Remove",exact:true}).first().waitFor();
  await phone.getByRole("button",{name:"Retry read"}).click();
  await phone.getByText("Warning: Missing cosmetic asset",{exact:true}).waitFor();
  await phone.getByLabel("Resume name").fill("Recovered Phone");
  await phone.getByLabel("Font for editable draft").selectOption("Instrument Sans");
  await phone.getByRole("button",{name:/Review source grouping/}).click();
  await phone.getByRole("button",{name:"Omit this source row",exact:true}).last().click();
  await phone.getByText("Warning: Explicit source grouping and omissions",{exact:true}).waitFor();
  const accept=phone.getByLabel("I reviewed the original values, proposed changes and remaining limitations");
  await accept.check();
  await phone.getByLabel("Add missing project files").selectOption("avatar.png");
  await phone.getByLabel("File for selected path").setInputFiles({name:"avatar.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXyoAAAAASUVORK5CYII=","base64")});
  await phone.getByRole("button",{name:"Remove",exact:true}).nth(1).waitFor();
  await phone.getByRole("button",{name:"Retry read"}).click();
  await phone.getByLabel("Resume name").waitFor();
  assert.equal(await phone.getByLabel("Resume name").inputValue(),"Recovered Phone");
  assert.equal(await phone.getByLabel("Font for editable draft").inputValue(),"Instrument Sans");
  await phone.getByText("Warning: Explicit source grouping and omissions",{exact:true}).waitFor();
  assert.equal(await accept.isChecked(),false);
  assert.equal(await phone.getByRole("button",{name:"Create imported resume"}).isDisabled(),true);
  await phone.getByRole("button",{name:"Show candidate preview"}).click();
  await phone.locator(".resume-sheet").getByText("Kept this line.").waitFor();
  assert.equal(await phone.locator(".resume-sheet").getByText("Omit this line.").count(),0);
  const geom=await phone.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth}));
  assert(geom.scrollWidth<=geom.width+1,"320px import dialog overflow");
  await accept.check();
  await phone.getByRole("button",{name:"Create imported resume"}).click();
  await phone.waitFor({state:"hidden"});
  await mobile.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
  await mobile.getByText("Imported revision 1 · content and preview verified.",{exact:true}).waitFor({state:"attached"});
  assert.deepEqual(posts,[]);
  assert.deepEqual(await mobile.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("resume-"))),[]);
  console.log("320px TeX recovery: blocked missing content, supplied local include, explicit cosmetic warning, same-source correction retention, fresh consent, exact guest save and no remote writes.");

  const desktop=await browser.newPage({viewport:{width:1280,height:900}});
  await desktop.goto(new URL("/?guest-test",origin).href);
  await desktop.getByRole("button",{name:"Import resume",exact:true}).click();
  const dialog=desktop.getByRole("dialog",{name:"Import resume"});
  const source=text=>String.raw`\documentclass{article}
\begin{document}
\section{Profile}
${text}
\end{document}`;
  await dialog.getByLabel("Resume file").setInputFiles({name:"multi.zip",mimeType:"application/zip",buffer:zip([["a.tex",source("Alpha")],["nested/b.tex",source("Bravo")]])});
  await dialog.getByRole("button",{name:"Read and review"}).click();
  await dialog.getByText("Choose the main TeX document and retry.",{exact:true}).waitFor();
  assert.equal(await dialog.getByRole("button",{name:"Create imported resume"}).count(),0);
  await dialog.getByRole("button",{name:"nested/b.tex",exact:true}).click();
  await dialog.getByRole("button",{name:"Retry read"}).click();
  await dialog.locator(".resume-sheet").getByText("Bravo",{exact:true}).waitFor();
  assert.equal(await dialog.locator(".resume-sheet").getByText("Alpha",{exact:true}).count(),0);
  await dialog.getByLabel("Resume file").setInputFiles({name:"hostile.zip",mimeType:"application/zip",buffer:zip([["../outside.tex",source("Unsafe")]])});
  await dialog.getByRole("button",{name:"Read and review"}).click();
  await dialog.getByText("Blocked: Could not continue",{exact:true}).waitFor();
  assert.equal(await dialog.getByRole("button",{name:"Create imported resume"}).count(),0);
  await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
  console.log("Desktop ZIP import: ambiguous main requires explicit selection, hostile traversal blocks review.");
}finally{await browser.close();}
