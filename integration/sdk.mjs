import test from 'node:test';
import assert from 'node:assert/strict';
import {hostname} from 'node:os';
import {investigate,model} from '../agent.mjs';
import {digest,load} from '../evidence.mjs';
import {connectMemory,runTrace,transportSucceeded} from '../trace.mjs';

test('Pinned SDK serializes one isolated, scrubbed agent transaction',async()=>{
  // This test runs in its own process. Only the model is simulated.
  process.env.SENTRY_NAME='private-host';
  process.env.SENTRY_RELEASE='private-release';
  process.env.SENTRY_TRACE='a'.repeat(32)+'-'+'b'.repeat(16)+'-0';
  process.env.SENTRY_DSN='https://deadbeef@o123.ingest.sentry.io/99';
  const bodies=[];
  const sdk=await connectMemory(body=>bodies.push(body));
  const rows=load('A'), run=digest(rows);
  const tools=['inspect_reviews','inspect_changes'];
  const replies=[
    {content:'private-message',tool_calls:tools.map(name=>({function:{name,arguments:{}}}))},
    {content:JSON.stringify({verdict:'mismatch',cause:'late_write',next:'omit_write'})}
  ];
  const chat=async()=>({model,message:{role:'assistant',...replies.shift()},
    prompt_eval_count:37-replies.length,eval_count:7-replies.length});
  const result=await runTrace(run,trace=>investigate(rows,chat,trace),sdk);
  assert.equal(transportSucceeded(result.telemetry),true);
  assert.equal(result.telemetry.mode,'memory');
  assert.equal(bodies.length,1);
  const [body]=bodies;
  assert.doesNotMatch(body,/private-|deadbeef|abcdef@|ingest\.|file:\/|server_name|stacktrace|messages|omit_write|handler|\.mjs/);
  assert.ok(!body.includes(hostname()) && !body.includes(process.cwd()));
  const lines=body.split('\n').map(line=>JSON.parse(line));
  assert.equal(lines.length,3);
  const [header,item,event]=lines;
  assert.deepEqual(Object.keys(header).sort(),['event_id','sdk','sent_at']);
  assert.equal(header.event_id,event.event_id);
  assert.equal(header.sdk.version,'10.78.2');
  assert.deepEqual(item,{type:'transaction'});
  assert.equal(event.transaction,'invoke_agent ReviewMoment');
  assert.equal(event.environment,'synthetic');
  const root=event.contexts.trace;
  assert.equal(root.parent_span_id,undefined);
  assert.equal(root.trace_id,result.traceId);
  assert.match(root.trace_id,/^[a-f0-9]{32}$/);
  assert.notEqual(root.trace_id,'a'.repeat(32));
  assert.equal(root.op,'gen_ai.invoke_agent');
  assert.equal(root.data['review.run'],run);
  assert.equal(root.data['gen_ai.agent.name'],'ReviewMoment');
  assert.deepEqual(event.spans.map(s=>s.description),
    ['chat '+model,...tools.map(name=>'execute_tool '+name),'chat '+model]);
  let previous=event.start_timestamp;
  const ids=new Set([root.span_id]);
  for (const s of event.spans) {
    assert.equal(s.parent_span_id,root.span_id);
    assert.equal(s.trace_id,result.traceId);
    ids.add(s.span_id);
    assert.equal(s.data['review.run'],run);
    assert.equal(s.op,'gen_ai.'+s.data['gen_ai.operation.name']);
    assert.ok(previous<=s.start_timestamp && s.start_timestamp<=s.timestamp && s.timestamp<=event.timestamp);
    previous=s.timestamp;
  }
  assert.equal(ids.size,5);
  const chats=event.spans.filter(s=>s.op==='gen_ai.chat').map(s=>s.data);
  assert.deepEqual(chats.map(d=>[d['gen_ai.request.model'],d['gen_ai.response.model'],
    d['gen_ai.usage.input_tokens'],d['gen_ai.usage.output_tokens']]),[[model,model,36,6],[model,model,37,7]]);
  const calls=event.spans.filter(s=>s.op==='gen_ai.execute_tool').map(s=>s.data);
  assert.deepEqual(calls.map(d=>d['gen_ai.tool.name']),tools);
  assert.deepEqual(calls.map(d=>Array.from({length:d['review.observations']},(_,i)=>d['review.ms_'+i])),
    [[1013,1761],[0,120,382,700,1400]]);
});
