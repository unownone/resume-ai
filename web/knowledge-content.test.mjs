import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factContent, contentFromFacts, factSearchText, copyFactContent } from './knowledge-content.ts';
import { guestWorkspace } from './guest-workspace.ts';
import { projectVisibleNodes } from '../server/resume-contract.ts';
import { selectResumeExport } from '../packages/domain/export-selection.ts';

test('reuses semantic trees without carrying document design, and links copied blocks', () => {
  const node = { id:'employer', type:'experience', text:'Example company', style:{color:'#ffffff'}, children:[{id:'role', type:'role',text:'Engineer',dates:'2020–2024', children:[{id:'list',type:'list',text:'',children:[{id:'b',type:'bullet',text:'Built tools',hidden:true}]}]}] };
  const content = factContent(node);
  assert.equal(content.style, undefined);
  const fact = {id:'fact',revision:1,category:'Experience',text:node.text,content};
  const result = contentFromFacts([fact]);
  const employer = result.children.find(n=>n.text==='Experience').children[0];
  assert.equal(employer.children[0].dates, '2020–2024');
  assert.equal(employer.children[0].children[0].children[0].hidden, true);
  assert.equal(employer.factId, 'fact');
  assert.notEqual(employer.id, node.id);
  assert.match(factSearchText(fact), /Built tools/);
  assert.equal(result.applied.length, 1);
});

test('applies matching legacy text and leaves unrelated facts untouched', () => {
  const result = contentFromFacts([{id:'a',revision:1,category:'Skills',text:'TypeScript'}, {id:'b',revision:1,category:'Unsorted',text:'Private note'}]);
  assert.equal(result.children.find(n=>n.text==='Skills').children[0].text, 'TypeScript');
  assert.deepEqual(result.applied.map(f=>f.id), ['a']);
});

test('hidden root knowledge stays private by default and explicit copies retain hidden state', () => {
  const secret = {id:'private-section',type:'section',text:'Skills',hidden:true,children:[{id:'secret-child',type:'bullet',text:'Fictional private restricted content'}]};
  const visible = {id:'public-section',type:'section',text:'Skills',children:[{id:'public-child',type:'paragraph',text:'Public sample'},{id:'hidden-child',type:'paragraph',text:'Hidden descendant',hidden:true}]};
  const facts = [{id:'hidden-root-fact',revision:1,category:'Skills',text:secret.text,content:factContent(secret)},{id:'visible-fact',revision:1,category:'Skills',text:visible.text,content:factContent(visible)}];
  const before = structuredClone(facts), result = contentFromFacts(facts);
  assert.deepEqual(result.applied.map(f=>f.id), ['visible-fact']);
  assert.deepEqual(facts,before);
  const sec = result.children.find(n=>n.text==='Skills');
  assert.equal(sec.children.length,2);
  assert.equal(sec.children[1].hidden,true);
  assert.doesNotMatch(JSON.stringify(result.children),/Fictional private restricted content/);
  assert.doesNotMatch(JSON.stringify(projectVisibleNodes(result.children)),/Hidden descendant|Fictional private restricted content/);
  const manual=copyFactContent(facts[0].content,facts[0].id);
  assert.equal(manual.hidden,true);
  assert.match(JSON.stringify(manual),/Fictional private restricted content/);
  assert.deepEqual(projectVisibleNodes([manual]),[]);
});

test('guest default knowledge reuse never exposes a hidden root in saved draft or export', async () => {
  const guest = guestWorkspace();
  await guest.call('fact_save',{category:'Skills',text:'Skills',content:[{id:'hidden-root',type:'section',text:'Skills',hidden:true,children:[{id:'private-leaf',type:'paragraph',text:'Guest private content'}]}]});
  await guest.call('fact_save',{category:'Skills',text:'Public skill'});
  const ws=guest.read(), before=structuredClone(ws.facts), result=contentFromFacts(ws.facts);
  assert.deepEqual(result.applied.map(f=>f.text),['Public skill']);
  await guest.call('draft_save',{name:'Guest fictional draft',folderId:ws.folders[0].id,design:{},children:result.children});
  const draft=guest.read().drafts[0];
  assert.deepEqual(guest.read().facts,before);
  assert.doesNotMatch(JSON.stringify(draft.children),/Guest private content/);
  assert.doesNotMatch(JSON.stringify(projectVisibleNodes(draft.children)),/Guest private content/);
  const view=selectResumeExport(draft,{format:'pdf',includeContact:true,includeLinks:true,includeImages:true});
  assert.doesNotMatch(JSON.stringify(view.draft.children),/Guest private content/);
  assert.match(JSON.stringify(view.draft.children),/Public skill/);
});
