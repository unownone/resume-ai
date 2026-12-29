"""Strictly compare real template exports against captured same-revision DOM and printed PDF.
No imported or user-authored content. Reuse unchanged production fidelity primitives.
"""
from pathlib import Path
import json, sys, hashlib, subprocess, importlib.util, os, shutil
import fitz
from PIL import Image
from fidelity_gate import compare_documents
from fidelity_word_sizes import native_word_size_pages
def load(name):
    spec=importlib.util.spec_from_file_location(name.replace('-','_'),Path(__file__).with_name(name+'.py'))
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
matrix=load('check-transfer-matrix')
native=load('render-transfer-case')
def hashfile(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def ref(root,p):return {'path':str(p.relative_to(root)),'sha256':hashfile(p)}
def run(args,cwd,log):
    with log.open('wb') as out:
        result=subprocess.run(args,cwd=cwd,stdout=out,stderr=subprocess.STDOUT,timeout=180)
    if result.returncode:raise RuntimeError('render failed: '+log.name)
script=Path(__file__).with_name('capture-consistent-raster.mjs')
root=Path(sys.argv[1]).resolve()
capture=json.loads((root/'browser-evidence.json').read_text())
preview=matrix.preview_pages(root,{'metadata':ref(root,root/'preview.json'),'rasters':[ref(root,root/f'preview-{n}.png') for n in range(1,capture['pages']+1)]},capture['revision'])[1]
assert hashfile(root/'preview.json')==capture['previewSha256']
assert hashfile(root/'fixture.json')==capture['fixtureSha256']
assert all(hashfile(root/f'preview-{i+1}.png')==r for i,r in enumerate(capture['previewRasterSha256']))
results={}
files={row['format']:root/row['file'] for row in capture['downloads']}
assert all(hashfile(root/row['file'])==row['sha256'] and capture['revision']==row['revision'] for row in capture['downloads'])
work=root/'native-render';work.mkdir(exist_ok=True)
renders={'pdf':files['pdf']}
renderer_versions={'pdf':'Chromium '+capture['browser']}
rendered_shas={'pdf':hashfile(files['pdf'])}
for kind,artifact in files.items():
    if kind=='pdf':continue
    try:
        sub=work/kind; sub.mkdir(exist_ok=True)
        if kind=='docx':
            run([sys.executable,str(Path(__file__).with_name('validate-docx-structure.py')),str(artifact)],sub,sub/'structure.log')
            run(['soffice','-env:UserInstallation='+(sub/'profile').as_uri(),'--headless','--convert-to','pdf','--outdir',str(sub),str(artifact)],sub,sub/'compile.log')
            rendered=sub/'export.pdf'
        elif kind.startswith('latex-zip'):
            native.unpack_generated_zip(artifact,sub)
            run(['lualatex','-no-shell-escape','-interaction=nonstopmode','-halt-on-error','main.tex'],sub,sub/'compile.log')
            rendered=sub/'main.pdf'
        else:
            shutil.copyfile(artifact,sub/'main.tex')
            run(['lualatex','-no-shell-escape','-interaction=nonstopmode','-halt-on-error','main.tex'],sub,sub/'compile.log')
            rendered=sub/'main.pdf'
        if not rendered.is_file():raise ValueError('Renderer produced no PDF')
        renders[kind]=rendered
        cmd='soffice' if kind=='docx' else 'lualatex'
        renderer_versions[kind]=subprocess.check_output([cmd,'--version'],text=True,stderr=subprocess.STDOUT,timeout=30).splitlines()[0]
        rendered_shas[kind]=hashfile(rendered)
    except Exception as exc:results[kind]={'passed':False,'error':str(exc)}
# Use a fresh raster run per native artifact including actual printed PDF; no
# fabricated reference, no alias between native and printed files. The direct
# downloaded printed PDF is itself the reference for the direct-PDF comparison.
pdf_pages=matrix.pdf_pages(renders['pdf'],work,'pdf-structural')
def compare_group(kind, rendered):
    d=work/('consistent-'+kind);d.mkdir()
    shutil.copyfile(renders['pdf'],d/'printed.pdf')
    documents={'reference':ref(d,d/'printed.pdf')}
    if kind!='pdf':
        shutil.copyfile(rendered,d/'native.pdf')
        assert hashfile(d/'native.pdf')!=hashfile(d/'printed.pdf')
        documents['docx' if kind=='docx' else 'latex-zip']=ref(d,d/'native.pdf')
    request={'policy':'chromium-pdfjs-96dpi-srgb-v1','dpi':96,'rgb_tolerance':0,'browser':{'version':capture['browser'],'executable_sha256':capture['browserExecutableSha256']},'documents':documents}
    (d/'consistent-raster-request.json').write_text(json.dumps(request))
    run(['node',str(script),str(d)],d,d/'raster.log')
    proof=json.loads((d/'consistent-raster/evidence.json').read_text())
    def raster_bound(pages, key):
        evidence=proof['documents'][key]
        assert len(pages)==len(evidence['pages'])
        for p,row in zip(pages,evidence['pages']):
            p['raster']=d/row['raster']['path']
            assert hashfile(p['raster'])==row['raster']['sha256']
        return pages
    printed=raster_bound([dict(p) for p in pdf_pages],'reference')
    if kind=='pdf':
        # The direct browser PDF shares the saved DOM layout. Reuse the same
        # independently witnessed literal-wrap gate as the transfer matrix;
        # native Word/TeX paths below still require their separate exact proof.
        live=compare_documents(preview,printed,work/'diff','live-pdf',require_styles=True,allow_verified_dom_wraps=True)
        return {'passed':live['passed'],'live':live,'printed':'identical direct download bytes; no independent native artifact','pageCount':len(printed)}
    actual=raster_bound(matrix.pdf_pages(rendered,work,kind+'-structural'),'docx' if kind=='docx' else 'latex-zip')
    sizes=native_word_size_pages(files['docx'],actual) if kind=='docx' else None
    live=compare_documents(preview,actual,work/'diff','live-'+kind,require_styles=True,word_half_point_pages=sizes)
    print_compare=compare_documents(printed,actual,work/'diff','printed-'+kind,require_styles=True,word_half_point_pages=sizes)
    return {'passed':live['passed'] and print_compare['passed'],'live':live,'printed':print_compare,'pageCount':len(actual)}
for kind,rendered in renders.items():
    try:
        results[kind]=compare_group(kind,rendered)
        results[kind]['rendererVersion']=renderer_versions[kind]
        results[kind]['renderedPdfSha256']=rendered_shas[kind]
    except Exception as exc:results[kind]={'passed':False,'error':str(exc)}
(root/'validation.json').write_text(json.dumps(results,indent=2))
for kind,val in results.items():
    print(kind,'PASS' if val['passed'] else 'FAIL',val.get('error',''),flush=True)
    for view in ('live','printed'):
       v=val.get(view)
       if isinstance(v,dict):
          for page in v['pages']:
             print(' ',view,'page',page['page'],'pixels',page.get('raster',{}).get('changed_percent'),'structure',page.get('structure',{}).get('failures'),'style',page.get('style',{}).get('passed'),flush=True)
