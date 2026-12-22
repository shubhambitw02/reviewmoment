import test from 'node:test';
import assert from 'node:assert/strict';
import {investigate,model,ollama} from '../agent.mjs';
import {digest,load} from '../evidence.mjs';
import {connectMemory,runTrace} from '../trace.mjs';

test('Truncation rejects content but preserves trustworthy usage in the failed span',async()=>{
  const rows=load('A'),bodies=[];
  const sdk=await connectMemory(body=>bodies.push(body));
  const chat=req=>ollama(req,async()=>({ok:true,json:async()=>({
    model,done:true,done_reason:'length',message:{role:'assistant',content:'private-partial'},
    prompt_eval_count:101,eval_count:96,prompt_eval_cached_count:45
  })}));
  await assert.rejects(runTrace(digest(rows),trace=>investigate(rows,chat,trace),sdk),/Incomplete/);
  assert.equal(bodies.length,1);
  assert.doesNotMatch(bodies[0],/private-partial|messages|stacktrace|Incomplete/);
  const event=JSON.parse(bodies[0].split('\n')[2]);
  assert.equal(event.contexts.trace.status,'internal_error');
  assert.equal(event.spans.length,1);
  const [span]=event.spans;
  assert.equal(span.status,'internal_error');
  assert.equal(span.data['gen_ai.usage.input_tokens'],101);
  assert.equal(span.data['gen_ai.usage.output_tokens'],96);
  assert.equal(span.data['gen_ai.usage.cache_read.input_tokens'],45);
});
