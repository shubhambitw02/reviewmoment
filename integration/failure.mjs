import test from 'node:test';
import assert from 'node:assert/strict';
import {investigate,model} from '../agent.mjs';
import {digest,load} from '../evidence.mjs';
import {connectMemory,runTrace} from '../trace.mjs';

test('Rejected attribution still records only the work that ran',async()=>{
  const rows=load('A');
  const replies=[
    {content:'',tool_calls:[{function:{name:'inspect_reviews',arguments:{}}}]},
    {content:JSON.stringify({verdict:'mismatch',cause:'late_write',next:'omit_write'})}
  ];
  const chat=async()=>({model,message:{role:'assistant',...replies.shift()},
    prompt_eval_count:11,eval_count:5});
  const bodies=[];
  const sdk=await connectMemory(body=>bodies.push(body));
  await assert.rejects(runTrace(digest(rows),trace=>investigate(rows,chat,trace),sdk),/Unsupported cause/);
  assert.equal(bodies.length,1);
  const event=JSON.parse(bodies[0].split('\n')[2]);
  assert.equal(event.contexts.trace.status,'internal_error');
  assert.deepEqual(event.spans.map(s=>s.description),['chat '+model,'execute_tool inspect_reviews','chat '+model]);
  assert.doesNotMatch(bodies[0],/Unsupported cause|late_write|omit_write|inspect_changes|stacktrace/);
});
