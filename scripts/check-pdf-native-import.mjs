// Optional independent fixture acceptance; Node PDF.js data extraction, no browser or export rendering.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {getDocument,OPS} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {appendPdfPage,emptyPdfEvidence,finishPdfEvidence,PDF_LIMITS} from '../web/pdf-import-evidence.ts';
import {readPdfVisualPage} from '../web/pdf-visual-evidence.ts';
import {readExactPdfLinkSegments} from '../web/pdf-link-segments.ts';
import {stageImport} from '../server/import-evidence.ts';
import {loadPortableFonts} from '../packages/latex/portable-fonts.ts';
assert(process.argv[2],'Pass input-manifest.json');
const path=resolve(process.argv[2]),root=dirname(path),manifest=JSON.parse(readFileSync(path,'utf8'));
assert(Array.isArray(manifest.fixtures)&&manifest.fixtures.length>=2);
const normalized=s=>s.normalize('NFC').replace(/\s/gu,'');
const unique=s=>[...new Set(s)].sort();
async function extract(bytes){
 assert(bytes.length<=PDF_LIMITS.bytes);
 const task=getDocument({data:new Uint8Array(bytes),disableFontFace:true,useWasm:false,stopAtErrors:true,useSystemFonts:false,fontExtraProperties:true,maxImageSize:65536,enableXfa:false,isEvalSupported:false});
 try{
  const doc=await task.promise;assert(doc.numPages>=1&&doc.numPages<=PDF_LIMITS.pages);
  const out=emptyPdfEvidence();
  for(let i=1;i<=doc.numPages;i++){
   const p=await doc.getPage(i),view=p.getViewport({scale:1}),items=(await p.getTextContent()).items.filter(x=>'str'in x),annotations=await p.getAnnotations({intent:'display'}),fonts=new Map();
   const operators=await p.getOperatorList({annotationMode:0});
   for(const id of new Set(items.filter(x=>x.str.trim()).map(x=>x.fontName))){
    for(let k=0;k<10&&!p.commonObjs.has(id);k++)await new Promise(r=>setTimeout(r,10));
    if(!p.commonObjs.has(id))continue;
    const face=p.commonObjs.get(id);if(face?.missingFile===false&&!face.isType3Font&&!face.isInvalidPDFjsFont&&typeof face.name==='string'&&/^[A-Za-z0-9+_. -]{1,150}$/.test(face.name))fonts.set(id,face.name);
   }
   const segments=readExactPdfLinkSegments(operators,OPS,id=>fonts.has(id)?p.commonObjs.get(id):undefined);
   const convert=(x,y)=>view.convertToViewportPoint(x,y);
   const visualPage=readPdfVisualPage(i,operators,OPS,convert,view.width,view.height);
   appendPdfPage(out,{number:i,width:view.width,height:view.height,rotation:view.rotation,items,annotations,fonts,segments,visualPage,convert});
   p.cleanup();
  }
  return finishPdfEvidence(out);
 }finally{await task.destroy()}
}
function assertTextAndLinks(result,referenceText,targets){
 const raw=result.evidence.rows.map(r=>r.runs.map(x=>x.text).join('')).join(' ');
 assert.equal(normalized(raw),normalized(referenceText));
 assert.deepEqual(unique(result.evidence.rows.flatMap(r=>r.runs.flatMap(x=>x.link?[x.link.href]:[]))),unique(targets));
 const words=[],urls=[];function walk(nodes){for(const x of nodes){words.push(x.text);if(x.dates)words.push(x.dates);urls.push(...(x.richText??[]).flatMap(y=>y.href?[y.href]:[]));walk(x.children??[])}}
 walk(stageImport(result.evidence).children);
 assert.equal(normalized(words.join(' ')),normalized(referenceText));assert.deepEqual(unique(urls),unique(targets));
}
for(const f of manifest.fixtures){
 assert(/^[\w-]+$/.test(f.id));const source=resolve(root,f.id,'source.pdf'),result=await extract(readFileSync(source));
 const native=spawnSync('pdftotext',['-raw',source,'-'],{encoding:'utf8',maxBuffer:8*1024*1024});assert.equal(native.status,0,native.stderr||String(native.error));
 assert.equal(result.pages.length,f.reference_pages.length);
 for(let i=0;i<result.pages.length;i++){assert(Math.abs(result.pages[i].widthPt-f.reference_pages[i].size[0])<=.1);assert(Math.abs(result.pages[i].heightPt-f.reference_pages[i].size[1])<=.1)}
 assertTextAndLinks(result,native.stdout,f.reference_pages.flatMap(x=>x.links));
 console.log(f.id,result.pages.length,'pages',result.evidence.rows.length,'rows',normalized(native.stdout).length,'ordered chars and exact links');
}
const bundle=await loadPortableFonts({design:{font:'Noto Sans'},children:[{id:'one',type:'paragraph',text:'Fictional'}]},async path=>new Response(readFileSync(new URL('../public'+path,import.meta.url))));
const font=bundle.files.find(([path])=>path==='fonts/notosans-normal-400.ttf')[1];
const gen=spawnSync('python',['-c',`import fitz,sys,io,base64,json
from PIL import Image
font=base64.b64decode(sys.stdin.read()); b=io.BytesIO();Image.new('RGB',(8,8),(255,20,20)).save(b,format='PNG')
d=fitz.open();p=d.new_page(width=595.276,height=841.89);p.insert_image(fitz.Rect(42,125,70,153),stream=b.getvalue());image=base64.b64encode(d.tobytes()).decode()
p.insert_font(fontname='NotoSans',fontbuffer=font)
p.insert_text((40,60),'Fictional Sidebar',fontsize=14,fontname='NotoSans',color=(.2,.2,.2));p.insert_text((40,90),'Skills',fontsize=10,fontname='NotoSans');p.insert_text((220,60),'Fictional Engineer',fontsize=14,fontname='NotoSans');p.insert_text((220,90),'Portfolio link',fontsize=10,fontname='NotoSans',color=(.7,.1,.1));p.insert_link({'kind':fitz.LINK_URI,'from':fitz.Rect(219,79,291,94),'uri':'https://example.test/portfolio'});p.draw_line((40,100),(555,100),color=(1,0,0),width=1);p.draw_rect(fitz.Rect(36,110,205,190),color=(0,0,0),width=.5)
print(json.dumps({'image':image,'decorated':base64.b64encode(d.tobytes()).decode(),'encrypted':base64.b64encode(d.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256,owner_pw='fictionalowner',user_pw='fictionaluser')).decode()}))`],{encoding:'utf8',input:Buffer.from(font).toString('base64'),maxBuffer:16*1024*1024});
assert.equal(gen.status,0,gen.stderr);const sample=JSON.parse(gen.stdout),bytes=key=>Buffer.from(sample[key],'base64');
await assert.rejects(extract(bytes('encrypted')),e=>e.name==='PasswordException');
await assert.rejects(extract(new TextEncoder().encode('%PDF-1.7\nfictional malformed')),e=>e.name==='InvalidPDFException');
await assert.rejects(extract(bytes('image')),/OCR/);
const decorated=await extract(bytes('decorated'));
assertTextAndLinks(decorated,'Fictional Sidebar Skills Fictional Engineer Portfolio link',['https://example.test/portfolio']);
assert(decorated.warnings.some(w=>w.code==='multi_column_reading_order_requires_review'));
const v=decorated.visualEvidence;assert(v);const els=v.pages[0].elements;
const nearBox=(actual,expected)=>actual.length===4&&actual.every((n,i)=>Math.abs(n-expected[i])<=.025);
assert(els.some(x=>x.kind==='rule'&&x.color==='#ff0000'&&x.strokeWidthPt===1&&nearBox(x.bbox,[40,100,555,100])));
assert(els.some(x=>x.kind==='border'&&x.color==='#000000'&&x.strokeWidthPt===.5&&nearBox(x.bbox,[36,110,205,190])));
assert(els.some(x=>x.kind==='image'&&x.pixelWidth===8&&x.pixelHeight===8&&nearBox(x.bbox,[42,125,70,153])));
assert(Object.values(v.rows).flat().some(x=>x.text==='Portfolio link'&&x.color==='#b21a1a'&&x.sizePt===10&&nearBox(x.bbox,[220,80,279.82,90])));
assert(v.pages[0].complete);
console.log('3/3 negative controls blocked; decorated source preserved text/link, color and rule/border/image evidence and uncertain order. Core extraction only; no browser/runtime or visual fidelity claim.');
