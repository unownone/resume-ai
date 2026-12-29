import assert from 'node:assert/strict'
import {writeFileSync,mkdirSync,readFileSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {publicTemplateCandidates} from '../packages/templates/public-catalog.ts'
import {captureSavedPreview} from './capture-saved-preview.mjs'
import {exportTrigger,exportDialog,selectFormat,setDisclosure} from './export-dialog-helpers.mjs'
import {rasterBrowserIdentity,rasterChromiumArgs,sha256File} from './raster-browser-pin.mjs'
import {latex} from '../packages/latex/index.ts'
import {templateRendererFingerprint} from './lib/template-proof.mjs'
assert(process.env.TEMPLATE_OUT_DIR,'Set a fresh output directory, never a repository or existing release path');
const rendererFingerprint=templateRendererFingerprint();
const root=resolve(process.env.TEMPLATE_OUT_DIR)
const origin=new URL(process.env.BASE_URL||'http://127.0.0.1:5298')
assert(['127.0.0.1','localhost'].includes(origin.hostname))
const wanted=process.argv.slice(2)
const candidates=publicTemplateCandidates.filter(t=>!wanted.length||wanted.includes(t.slug)||wanted.includes('--other')&&t.slug!=='single')
assert(candidates.length>0)
const browserIdentity=await rasterBrowserIdentity()
const browser=await chromium.launch({executablePath:browserIdentity.path,args:rasterChromiumArgs})
const api=async(key,body)=>{
 const response=await fetch(new URL('/api/'+key,origin),{method:'POST',headers:{Authorization:'Bearer dev',Origin:origin.origin,'Content-Type':'application/json'},body:JSON.stringify(body)})
 const data=await response.json()
 assert(response.ok,JSON.stringify(data))
 return data
}
try{
 for(const candidate of candidates){
 const dir=join(root,candidate.slug)
 assert(!existsSync(dir),'Require fresh candidate output directory: '+dir); assert(!existsSync(join(dir,'browser-evidence.json')),'Use a fresh capture directory: '+dir);
 mkdirSync(dir,{recursive:true})
 writeFileSync(join(dir,'candidate.json'),JSON.stringify(candidate,null,2))
 const workspace=await api('workspace',{})
 const name=candidate.draftName
 const saved=await api('draft_save',{name,folderId:workspace.folders[0].id,design:candidate.design,children:candidate.children})
 const draft=saved.drafts.find(d=>d.name===name)
 assert(draft)
 assert.deepEqual(draft.design,candidate.design)
 assert.deepEqual(draft.children,candidate.children)
 writeFileSync(join(dir,'fixture.json'),JSON.stringify(draft,null,2))
 const page=await browser.newPage({viewport:{width:1860,height:1350},deviceScaleFactor:1,acceptDownloads:true,reducedMotion:'reduce',colorScheme:'light'})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>{const url=new URL(route.request().url());return url.origin===origin.origin||['data:','blob:'].includes(url.protocol)?route.continue():route.abort()})
 try{
 await page.goto(new URL('/resumes/'+draft.id,origin).href,{waitUntil:'domcontentloaded',timeout:120000})
 await page.getByText('Saved · Rev '+draft.revision,{exact:true}).waitFor({timeout:90000})
 const pages=await captureSavedPreview(page,draft,dir)
 await exportTrigger(page).click()
 const sheet=exportDialog(page)
 await setDisclosure(sheet,'Customize')
 await sheet.getByText('Saved revision '+draft.revision,{exact:false}).waitFor()
 const downloads=[]
 async function download(format,selection,file,fonts){
 await selectFormat(sheet,selection)
 if(selection==='latex'){
 const toggle=sheet.getByRole('checkbox',{name:'Include licensed fonts',exact:true})
 if(await toggle.count()){
 if(await toggle.isEnabled()&&await toggle.isChecked()!==fonts) await toggle[fonts?'check':'uncheck']()
 if(fonts&&!await toggle.isChecked())return
 }else if(fonts)return
 }
 const trigger=selection==='pdf'?sheet.getByRole('link',{name:'Download PDF',exact:true}):selection==='latex'?sheet.getByRole('link',{name:'Download LaTeX ZIP',exact:true}):sheet.getByRole('button',{name:'Download Word DOCX',exact:true})
 await trigger.waitFor({timeout:90000})
 const [d]=await Promise.all([page.waitForEvent('download',{timeout:90000}),trigger.click({noWaitAfter:true})]);assert.equal(await d.failure(),null);await d.saveAs(join(dir,file))
 downloads.push({format,file,sha256:await sha256File(join(dir,file)),revision:draft.revision})
 }
 await download('pdf','pdf','export.pdf')
 if(!process.env.PDF_ONLY){
 await download('latex-zip-no-fonts','latex','export-no-fonts.zip',false)
 await download('latex-zip','latex','export.zip',true)
 await download('docx','docx','export.docx')
 writeFileSync(join(dir,'export.tex'),latex(draft))
 downloads.push({format:'tex',file:'export.tex',sha256:await sha256File(join(dir,'export.tex')),revision:draft.revision})
 }
 const latest=(await api('resume_preview',{id:draft.id,revision:draft.revision})).draft
 const canonicalNodes=nodes=>nodes.map(({children,...node})=>({...node,children:canonicalNodes(children??[])})); assert.equal(latest.revision,draft.revision); assert.equal(latest.id,draft.id); assert.deepEqual(latest.design,draft.design); assert.deepEqual(canonicalNodes(latest.children),canonicalNodes(draft.children))
 assert.equal(errors.length,0,errors.join('\n'))
 writeFileSync(join(dir,'browser-evidence.json'),JSON.stringify({rendererFingerprint,browserExecutableSha256:browserIdentity.sha256,browser:browser.version(),pages,revision:draft.revision,downloads,previewSha256:await sha256File(join(dir,'preview.json')),fixtureSha256:await sha256File(join(dir,'fixture.json')),previewRasterSha256:await Promise.all(Array.from({length:pages},(_,i)=>sha256File(join(dir,'preview-'+(i+1)+'.png'))))},null,2))
 console.log('Captured',candidate.slug,pages,downloads.map(d=>d.format))
 }catch(e){console.error('Capture failed',candidate.slug,e);writeFileSync(join(dir,'capture-error.txt'),String(e));await page.screenshot({path:join(dir,'capture-error.png')}).catch(()=>{});process.exitCode=1}
 finally{await page.close()}
 }
}finally{await browser.close()}
