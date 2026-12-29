import {templateRendererFingerprint} from './lib/template-proof.mjs';
import {publicTemplateCandidates} from '../packages/templates/public-catalog.ts'
import {readFileSync,mkdirSync,writeFileSync,copyFileSync,existsSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
const sha=b=>createHash('sha256').update(b).digest('hex')
if(!process.env.TEMPLATE_OUT_DIRS||!process.env.TEMPLATE_PACKAGE_DIR)throw Error("Set explicit capture roots and a fresh package output directory");
const roots=process.env.TEMPLATE_OUT_DIRS.split(":").map(p=>resolve(p)),out=resolve(process.env.TEMPLATE_PACKAGE_DIR);
if(existsSync(out)&&readdirSync(out).length)throw Error("Package output directory must be empty");
const rendererFingerprint=templateRendererFingerprint();
const entries={},audit={schemaVersion:1,rendererFingerprint,policy:{dpi:96,rgbTolerance:0,strictChangedPercentExclusive:10,wordSizePolicy:'nearest-native-half-point-only',raster:'chromium-pdfjs-96dpi-srgb-v1'},entries:{}}
const variantMap={
 pdf:['pdf','export.pdf','application/pdf','pdf'],
 docx:['docx','export.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document','docx'],
 tex:['tex','export.tex','application/x-tex','tex'],
 'latex-zip-no-fonts':['zip','export-no-fonts.zip','application/zip','zip'],
 'latex-zip':['zip-fonts','export.zip','application/zip','zip'],
}
for(const candidate of publicTemplateCandidates){
 const slug=candidate.slug,candidateSha256=sha(JSON.stringify(candidate));
 const options=roots.map(root=>join(root,slug)).filter(dir=>existsSync(join(dir,'validation.json'))&&existsSync(join(dir,'candidate.json'))&&sha(JSON.stringify(JSON.parse(readFileSync(join(dir,'candidate.json')))))===candidateSha256).map(dir=>({dir,result:JSON.parse(readFileSync(join(dir,'validation.json')))})).filter(({result})=>result.pdf?.passed).sort((a,b)=>Object.values(b.result).filter(r=>r.passed).length-Object.values(a.result).filter(r=>r.passed).length);
 if(!options.length)continue;
 const {dir:source,result}=options[0]
 if(!result.pdf?.passed) continue
 const captured=JSON.parse(readFileSync(join(source,'candidate.json')))
 if(sha(JSON.stringify(captured))!==sha(JSON.stringify(candidate))) throw Error('Candidate drift: '+slug)
 const evidence=JSON.parse(readFileSync(join(source,'browser-evidence.json')))
 if(evidence.rendererFingerprint!==rendererFingerprint)throw Error('Capture engine fingerprint mismatch: '+slug)
 const base=join(out,'template-assets',slug)
 mkdirSync(base,{recursive:true})
 function make(file,extension,expected){
   const bytes=readFileSync(join(source,file)), hash=sha(bytes)
   if(hash!==expected)throw Error('Unbound artifact '+slug+'/'+file)
   const filename=hash+'-'+slug+extension
   copyFileSync(join(source,file),join(base,filename))
   return {url:'/template-assets/'+slug+'/'+filename,sha256:hash,bytes:bytes.length}
 }
 const preview=[]
 for(let i=0;i<evidence.pages;i++){
  const file='preview-'+(i+1)+'.png',png=readFileSync(join(source,file))
  preview.push({...make(file,'-page-'+(i+1)+'.png',evidence.previewRasterSha256[i]),width:png.readUInt32BE(16),height:png.readUInt32BE(20)})
 }
 const variants={},proof={candidateSha256,browser:evidence.browser,browserExecutableSha256:evidence.browserExecutableSha256,fixtureSha256:evidence.fixtureSha256,previewSha256:evidence.previewSha256,previewRasterSha256:evidence.previewRasterSha256,validationSha256:sha(readFileSync(join(source,'validation.json'))),variants:{}}
 for(const [kind,[name,file,mime,ext]] of Object.entries(variantMap)){
  const row=result[kind]
  if(!row?.passed)continue
  const live=Math.max(...row.live.pages.map(p=>p.raster.changed_percent))
  const printed=kind==='pdf'?0:Math.max(...row.printed.pages.map(p=>p.raster.changed_percent))
  if(!(live<10&&printed<10&&row.pageCount===evidence.pages))throw Error('Strict gate drift '+slug+'/'+kind)
  variants[name]={...make(file,'.'+ext,evidence.downloads.find(d=>d.format===kind)?.sha256),mime,filename:slug+(name==='zip-fonts'?'-fonts':'')+'.'+ext,pageCount:row.pageCount,visual:{live,printed}};
  const pagesFrom=v=>v.pages.map(p=>({page:p.page,dimensions:p.raster.actual_dimensions,changedPercent:p.raster.changed_percent,structurePassed:p.structure.passed,stylePassed:p.style.passed}));
  proof.variants[name]={sha256:variants[name].sha256,bytes:variants[name].bytes,renderedPdfSha256:row.renderedPdfSha256??(kind==='pdf'?variants[name].sha256:undefined),rendererVersion:row.rendererVersion??(kind==='pdf'?'Chromium '+evidence.browser:undefined),live:pagesFrom(row.live),printed:kind==='pdf'?{identity:'Reference equals exact downloaded PDF',changedPercent:0}:pagesFrom(row.printed)}
 }
 entries[slug]={candidateSha256,preview,variants};audit.entries[slug]=proof
}
mkdirSync(out,{recursive:true});writeFileSync(join(out,'verified.json'),JSON.stringify({schemaVersion:1,entries},null,2)+'\n')
writeFileSync(join(out,'validation-proof.json'),JSON.stringify(audit,null,2)+'\n');console.log('Published candidates',Object.keys(entries))
