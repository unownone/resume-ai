import { openImportDetails } from "./workspace-import-ui.mjs";
// Run against local fictional fixture manifest, independently authored source PDFs.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {captureSavedPreview} from './capture-saved-preview.mjs';
import {observedPreview,assertGuestPreview} from './guest-preview-proof.mjs';
const built=process.env.RESUME_BUILT_UI==='1';
const manifestPath=resolve(process.env.PDF_FIXTURE_MANIFEST||'');
const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
const dir=resolve(process.env.PDF_SOURCE_PREVIEW_DIR||'/tmp/resume-pdf-source-preview');
const origin=new URL(process.env.BASE_URL);
assert(['127.0.0.1','localhost','[::1]'].includes(origin.hostname));
const cases=manifest.cases.filter(c=>c.source_format==='pdf');assert(cases.length>=2);
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args:['--no-sandbox']});
async function api(key,body){const res=await fetch(new URL('/api/'+key,origin),{method:'POST',headers:{Authorization:'Bearer dev',Origin:origin.origin,'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await res.json();assert(res.ok,JSON.stringify(data));return data;}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
try{
 for(const spec of cases){
  assert(/^[a-z0-9-]+$/.test(spec.id));const target=join(dir,spec.id);mkdirSync(target,{recursive:true});
  const source=readFileSync(resolve(dirname(manifestPath),spec.source_input.path));assert.equal(sha(source),spec.source_input.sha256);
  const reference=readFileSync(resolve(dirname(manifestPath),spec.source_reference_pdf.path));assert.equal(sha(reference),spec.source_reference_pdf.sha256);
  writeFileSync(join(target,'source.pdf'),reference);
  const page=await browser.newPage({viewport:{width:1860,height:1350},deviceScaleFactor:1,reducedMotion:'reduce',colorScheme:'light'});
  try{
   const posts=[];if(built)page.on('request',req=>{if(req.method()==='POST'&&new URL(req.url()).pathname.startsWith('/api/'))posts.push(req.url());});
   await page.goto(new URL('/resumes',origin).href);await page.getByRole('button',{name:'Import resume',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Import resume'});
   await dialog.getByLabel('Resume file').setInputFiles({name:spec.id+'.pdf',mimeType:'application/pdf',buffer:source});await dialog.getByRole('button',{name:'Read and review'}).click();
   const name=dialog.getByLabel('Resume name');const blocked=dialog.getByText('Blocked: Could not continue',{exact:true});await name.or(blocked).waitFor({timeout:90000});
   if(await blocked.isVisible()){writeFileSync(join(target,'blocked.txt'),await dialog.innerText());throw Error('Raw PDF import blocked: '+spec.id);}
   await openImportDetails(dialog);
   const title='PDF source review '+spec.id;await name.fill(title);
   for(const label of [/Use detected source paper:/,/Use verified mixed source run sizes/,/Use measured source text sizes/,/Use exact-name bundled source faces/,/Use measured uniform source text colors/,/Use verified mixed source run colors/,/Use verified source link accent:/,/Use verified source links without underlines/,/Use observed left text inset:/]){
    const option=dialog.getByLabel(label);if(await option.count()&&await option.isEnabled())await option.check();
   }
   // Explicitly acknowledge suggestions, never apply invented group/date corrections.
   writeFileSync(join(target,'review.txt'),await dialog.innerText());
   assert.equal((await api('workspace',{})).drafts.filter(d=>d.name===title).length,0);
   const guestCandidate=built?await observedPreview(dialog):null;
   await dialog.getByLabel('I reviewed the original values, proposed changes and remaining limitations').check();
   await dialog.getByRole('button',{name:'Create imported resume'}).click();await dialog.waitFor({state:'hidden',timeout:90000});await page.waitForURL(/\/resumes\/[a-f0-9-]+$/u);
   if(built){
     const proof=await assertGuestPreview(page,guestCandidate,posts);
     assert.equal((await api('workspace',{})).drafts.filter(d=>d.name===title).length,0);
     // No guest persistence or internal state access. The exact rendered
     // guest content and intrinsic paper size are the comparison fixture.
     const paper=proof[0].width===816?'Letter':'A4';
     const firstId=proof[0].blocks[0].id;
     const observed={revision:1,design:{paper},children:[{id:firstId}]};
     writeFileSync(join(target,'fixture.json'),JSON.stringify({revision:1,guest:true,design:{paper},observedBlocks:proof.flatMap(p=>p.blocks)},null,2));
     const count=await captureSavedPreview(page,observed,target,{guest:true});
     console.log(spec.id,'verified guest revision 1, no writes; captured pages',count);
   }else{
   const draft=(await api('workspace',{})).drafts.find(d=>d.name===title);assert(draft);assert.equal(draft.revision,1);
   const pinned=(await api('resume_preview',{id:draft.id,revision:1})).draft;
   const canonical=nodes=>nodes.map(({children=[],...node})=>({...node,children:canonical(children)}));
   assert.deepEqual(canonical(pinned.children),canonical(draft.children));assert.deepEqual(pinned.design,draft.design);
   writeFileSync(join(target,'fixture.json'),JSON.stringify({revision:1,design:pinned.design,children:pinned.children},null,2));
   await page.reload({waitUntil:"domcontentloaded"});const count=await captureSavedPreview(page,pinned,target);
   const latest=(await api('resume_preview',{id:draft.id,revision:1})).draft;assert.deepEqual(latest,pinned);
   console.log(spec.id,'saved revision',draft.revision,'captured pages',count);   }

  }finally{await page.close();}
 }
}finally{await browser.close();}
