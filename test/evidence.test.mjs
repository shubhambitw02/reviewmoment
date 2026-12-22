import test from 'node:test';
import assert from 'node:assert/strict';
import {load,inspect,validate,project,compare,digest} from '../evidence.mjs';

for(const [key,expected,end] of [['A','mismatch',false],['B','match',false],['C','mismatch',true],['D','match',false]]) {
  test('Browser capture '+key,()=>{
    const rows=load(key);
    const result=compare(rows);
    assert.equal(result.firstReview,expected);
    assert.equal(result.finalMismatch,end);
    assert.equal(result.clicks.length,2);
    assert.equal(result.clicks[1].label,key==='C'?1:2);
    assert.ok(result.clicks.every(x=>x.handler===2));
    assert.ok(inspect(rows,'inspect_changes').every(x=>!('handler' in x)));
    assert.match(digest(rows),/^[0-9a-f]{16}$/);
  });
}
test('No click evidence remains unknown',()=>assert.equal(compare(load('A').slice(-1)).firstReview,'unknown'));
test('Can only read fixed case IDs and tools',()=>{
  assert.throws(()=>load('../A')); assert.throws(()=>inspect(load('B'),'constructor'));
});
test('Reject extra fields and invalid timings',()=>{
  const rows=load('C');
  rows[1].name='private';
  assert.throws(()=>validate(rows)); delete rows[1].name;
  rows[2].ms=0;
  assert.throws(()=>validate(rows));
});
test('Projection discards note and compares the same click twice',()=>{
  const raw={timeline:['review','review','end'].map((tag,ms)=>({tag,ms,view:'1 Artikel',note:'private',live:true,q:2})),
    decisions:[[2,'•\n1 Artikel'],[2,'1 Artikel']],errors:[]};
  assert.ok(!JSON.stringify(project(raw)).includes('private'));
  raw.decisions[0][1]='2 items';
  assert.throws(()=>project(raw));
});
