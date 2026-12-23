// Optional local acceptance with independently compiled, fictional input fixtures.
// Usage: node scripts/check-tex-import-native.mjs /path/to/input-manifest.json
// Native inputs remain outside the repository; this never compiles supplied TeX.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {prepareTexImport} from '../web/tex-import-evidence.ts';
import {stageImport} from '../server/import-evidence.ts';
assert(process.argv[2], 'Pass input-manifest.json');
const path=resolve(process.argv[2]), root=dirname(path), manifest=JSON.parse(readFileSync(path,'utf8'));
assert(Array.isArray(manifest.fixtures)&&manifest.fixtures.length>=2,'Need at least two independent fixtures');
const file=p=>{const b=readFileSync(p);return {name:basename(p),size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}};
const normalized=s=>s.normalize('NFC').replace(/[\s\u2022]/gu,'');
const targets=s=>[...new Set(s)].sort();
for(const f of manifest.fixtures){
 assert(/^[\w-]+$/.test(f.id),'Invalid fixture key');
 for(const ext of ['tex','zip']){
  const dir=resolve(root,f.id), result=await prepareTexImport(file(resolve(dir,`resume.${ext}`)));
  assert(result.evidence,`${f.id}/${ext}: blocked evidence`);
  const raw=result.evidence.rows.map(row=>row.runs.map(r=>r.text).join('')+(row.date?' '+row.date.text:'')).join(' ');
  const expectedLinks=targets(f.reference_pages.flatMap(p=>p.links));
  const native=spawnSync('pdftotext',['-raw',resolve(dir,ext==='zip'?'zip-reference.pdf':'source.pdf'),'-'],{encoding:'utf8',maxBuffer:8*1024*1024});
  assert.equal(native.status,0,native.stderr||String(native.error));
  assert.equal(normalized(raw),normalized(native.stdout),`${f.id}/${ext}: raw text`);
  assert.deepEqual(targets(result.evidence.rows.flatMap(row=>row.runs.flatMap(r=>r.link?[r.link.href]:[]))),expectedLinks,`${f.id}/${ext}: raw URLs`);
  const text=[],links=[];
  function walk(nodes){for(const node of nodes){text.push(node.text+(node.dates?' '+node.dates:''));links.push(...(node.richText??[]).flatMap(r=>r.href?[r.href]:[]));walk(node.children??[])}}
  walk(stageImport(result.evidence).children);
  assert.equal(normalized(text.join(' ')),normalized(native.stdout),`${f.id}/${ext}: staged text`);
  assert.deepEqual(targets(links),expectedLinks,`${f.id}/${ext}: staged URLs`);
  console.log(f.id,ext,normalized(raw).length,'ordered normalized chars',expectedLinks.length,'unique links',result.issues.length,'warnings',result.declaredPaper);
 }
}
const negatives=resolve(root,'fictional-platform-5y');
await assert.rejects(prepareTexImport(file(resolve(negatives,'hostile-traversal.zip'))),/unsafe|path/i);
const blocked=await prepareTexImport(file(resolve(negatives,'missing-required-source.zip')));
assert.equal(blocked.evidence,null);assert(blocked.issues.some(i=>i.kind==='missing-content'));
console.log('2/2 negative fixture controls passed; no visual fidelity claim.');
