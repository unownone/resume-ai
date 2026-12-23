import test from 'node:test';
import assert from 'node:assert/strict';
import {latexZip} from './index.ts';
import {parseTexProject,readTexZip} from './project-import.ts';
import {portableInlineHeadingCommand} from './inline-heading.ts';
import type {ResumeDraft} from '../domain/types.ts';
const draft={design:{font:'Inter',size:10,paper:'A4',margin:15,gap:5,color:'#175b83',align:'left'},children:[{id:'body',type:'paragraph',text:'Prior editable paragraph.'},{id:'heading',type:'section',text:'Next heading',inlineAfter:'body',typography:{spaceBefore:0,font:'Inter',size:12,weight:700,color:'#175b83',letterSpacing:0},children:[{id:'child',type:'paragraph',text:'Continued child.'}]}]} satisfies Pick<ResumeDraft,'children'|'design'>;
const rows=(nodes:ReturnType<typeof parseTexProject>['nodes']):typeof nodes=>nodes.flatMap(n=>[n,...rows(n.children??[])]);
test('actual portable inline writer is recovered as editable adjacent paragraph and section with advisory source relation',async()=>{
 const p=parseTexProject(await readTexZip(latexZip(draft)),'main.tex'),flat=rows(p.nodes);
 assert.deepEqual(flat.map(n=>[n.type,n.text]),[['paragraph','Prior editable paragraph.'],['section','Next heading'],['paragraph','Continued child.']]);
 assert.equal(p.sourceTypography?.[flat[1].id].inlineAfterSourceId,flat[0].id);assert.equal(p.issues.some(i=>i.kind==='missing-content'),false);
 assert.equal(flat[1].inlineAfter,undefined); // only explicit same-region review may promote the local proof
});
test('redefinition or missing same-paragraph terminator retains visible labels but cannot claim the portable relation',async()=>{
 const files=await readTexZip(latexZip(draft)),source=new TextDecoder().decode(files.get('main.tex'));
 for(const altered of [source.replace(portableInlineHeadingCommand,portableInlineHeadingCommand.replace('\\space{#1}','{#1}')),source.replace('Next heading}\\par}', 'Next heading}\\vspace{2pt}\\par}')]){
  const p=parseTexProject(new Map([['main.tex',new TextEncoder().encode(altered)]]),'main.tex'),flat=rows(p.nodes);
  assert(flat.map(n=>n.text).join(' ').includes('Prior editable paragraph. Next heading'));
  assert.equal(Object.values(p.sourceTypography??{}).some(t=>t.inlineAfterSourceId),false);
  assert(p.issues.some(i=>i.message.includes('inline heading relation')));
 }
});
