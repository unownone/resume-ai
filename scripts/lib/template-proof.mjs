import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import assert from "node:assert/strict";
const sha=b=>createHash("sha256").update(b).digest("hex");
const digest=/^[0-9a-f]{64}$/u;
// Bind proof to export/runtime source and pinned font/dependency bytes, not
// unrelated product commits. Recompute and recapture after an exporter edit.
const trackedRoots=["packages/domain","packages/fonts","packages/latex","packages/word","public/fonts"];
const fixed=["packages/templates/gallery.ts","packages/templates/index.ts","web/Preview.tsx","web/preview.css","web/resume-pdf.tsx","web/print-geometry.ts","web/resume-fonts.ts","web/resume-fonts.css","web/ResumePdfExport.tsx","web/ResumeWordExport.tsx","web/ResumeLatexExport.tsx","web/paginate.ts","package-lock.json"];
export function templateRendererFingerprint(root=process.cwd()){
 const files=fixed.map(p=>resolve(root,p));
 function add(directory){
  for(const entry of readdirSync(directory,{withFileTypes:true})){
   const p=join(directory,entry.name);
   if(entry.isDirectory())add(p);
   else if(entry.isFile()&&!/\.test\.[mc]?[jt]sx?$/u.test(entry.name))files.push(p);
  }
 }
 trackedRoots.forEach(p=>add(resolve(root,p)));
 return sha(JSON.stringify(files.sort().map(p=>[relative(root,p),sha(readFileSync(p))])));
}
export function validateTemplateProof(templates,proof,root=process.cwd()){
 return validateTemplateProofForFingerprint(templates,proof,templateRendererFingerprint(root));
}
// Historical releases are validated against their independently pinned original renderer fingerprint.
export function validateTemplateProofForFingerprint(templates,proof,fingerprint){
 assert.equal(proof.schemaVersion,1);
 assert.deepEqual(proof.policy,{dpi:96,rgbTolerance:0,strictChangedPercentExclusive:10,wordSizePolicy:"nearest-native-half-point-only",raster:"chromium-pdfjs-96dpi-srgb-v1"});
 assert.equal(proof.rendererFingerprint,fingerprint,"Template renderer changed; rerun strict artifact validation before publishing.");
 assert.equal(Object.keys(proof.entries).length,templates.length);
 for(const t of templates){
   const e=proof.entries[t.slug];assert(e,"Missing template proof: "+t.slug);
   assert.equal(e.candidateSha256,t.candidateSha256);
   for(const key of ["browserExecutableSha256","fixtureSha256","previewSha256","validationSha256"])assert(digest.test(e[key]),"Missing proof digest "+key);
   assert(typeof e.browser==="string"&&e.browser.length>0);
   assert.deepEqual(e.previewRasterSha256,t.preview.map(p=>p.sha256));
   assert.equal(Object.keys(e.variants).length,Object.keys(t.variants).length);
   for(const [kind,f] of Object.entries(t.variants)){
    const v=e.variants[kind];assert(v,"Missing proof variant "+t.slug+"/"+kind);
    assert.equal(v.sha256,f.sha256);assert.equal(v.bytes,f.bytes);
    assert(digest.test(v.renderedPdfSha256),"Missing native rendering digest "+t.slug+"/"+kind);
    assert(typeof v.rendererVersion==="string"&&v.rendererVersion.length>0,"Missing renderer version "+t.slug+"/"+kind);
    const compare=(pages,max)=>{
      assert.equal(pages.length,t.preview.length);
      const percents=pages.map((p,i)=>{
        assert.equal(p.page,i+1);assert.deepEqual(p.dimensions,[t.preview[i].width,t.preview[i].height]);
        assert(p.structurePassed===true&&p.stylePassed===true,"Structure/style gate failed "+t.slug+"/"+kind);
        assert(Number.isFinite(p.changedPercent)&&p.changedPercent>=0&&p.changedPercent<10);
        return p.changedPercent;
      });
      assert.equal(Math.max(...percents),max);
    };
    compare(v.live,f.visual.live);
    if(kind==="pdf"){assert.equal(v.renderedPdfSha256,f.sha256);assert.equal(v.printed.identity,"Reference equals exact downloaded PDF");assert.equal(v.printed.changedPercent,0);assert.equal(f.visual.printed,0);}
    else compare(v.printed,f.visual.printed);
   }
 }
}
