import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnose} from '../diagnosis.mjs';
import {investigate,readUsage} from '../agent.mjs';
import {load} from '../evidence.mjs';

test('Divergence starts at the first surviving stale write, even with repeat delivery',async()=>{
  const rows=load('A');
  rows.splice(4,0,{...rows[3],ms:880});
  const {report,result}=diagnose(rows);
  assert.equal(result.cause,'late_write');
  assert.deepEqual(report.experiment.writeTimesMs,[700,880]);
  assert.match(report.finding,/700 ms/);
  assert.equal(report.experiment.executed,false);
  assert.deepEqual(report.changesAfterReview.map(r=>r.ms),[1400]);
  assert.equal(report.laterReviews[0].label,2);
  const replies=[
    {content:'',tool_calls:['inspect_reviews','inspect_changes'].map(name=>({function:{name,arguments:{}}}))},
    {content:JSON.stringify(result)}
  ];
  const outcome=await investigate(rows,async()=>({message:{role:'assistant',...replies.shift()},
    prompt_eval_count:15,eval_count:2}),(_op,_name,work)=>work(()=>{}));
  assert.deepEqual(outcome.report,report);
  assert.equal(outcome.result.evidence.lastWrite.ms,880);
  rows.splice(4,0,{...rows[6],ms:775});
  assert.deepEqual(diagnose(rows).report.experiment.writeTimesMs,[880]);
});

test('Repeated writes do not resolve a tie at the first divergence',()=>{
  const rows=load('A');
  rows.splice(3,0,{...rows[3],ms:rows[2].ms});
  const {result,report}=diagnose(rows);
  assert.equal(result.cause,'undetermined');
  assert.match(report.limits.join(' '),/timestamp/);
  assert.deepEqual(report.experiment.writeTimesMs,[382,700]);
});

test('Disagreement with the request and agreement at one click are separate facts',()=>{
  const rows=load('A');
  rows[4].handler=1;
  const {result,report}=diagnose(rows);
  assert.equal(result.verdict,'match');
  assert.equal(report.observed.requestSatisfied,false);
  assert.match(report.limits.join(' '),/handler disagrees/);
  assert.equal(result.next,'check_handler');
  assert.equal(diagnose(load('B')).report.observed.requestSatisfied,true);
});

test('Missing and contradictory evidence explain different uncertainties',()=>{
  const cases=[
    [rows=>rows.splice(2,1),/No acceptance/],
    [rows=>rows.splice(3,1),/No surviving write/],
    [rows=>{rows[3].state=1;},/state changed/],
    [rows=>{rows[3].attached=false;},/disconnected/],
    [rows=>{rows[5].ms=rows[4].ms;},/order is unknown/],
    [rows=>rows.splice(0,7),/No handler/]
  ];
  for (const [edit,expect] of cases) {
    const rows=load('A');
    edit(rows);
    const {result,report}=diagnose(rows);
    assert.equal(result.cause,'undetermined');
    assert.match(report.limits.join(' '),expect);
    assert.ok(report.alternative && report.experiment.interpretation);
  }
});

test('Cached input is a subset of total input and is never guessed',()=>{
  const usage={prompt_eval_count:15,eval_count:4};
  for (const cached of [-1,16,1.1,'15',null,undefined])
    assert.deepEqual(readUsage({...usage,prompt_eval_cached_count:cached}),{input:15,output:4});
  for (const cached of [0,15])
    assert.deepEqual(readUsage({...usage,prompt_eval_cached_count:cached}),{input:15,output:4,cached});
});
