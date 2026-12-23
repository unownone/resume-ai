import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factContent, contentFromFacts, factSearchText } from './knowledge-content.ts';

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
