import test from 'node:test';
import assert from 'node:assert/strict';
import {load,digest} from '../evidence.mjs';
import {investigate,ollama,model} from '../agent.mjs';
import {authorize,sanitize,runTrace,connectMemory,transportSucceeded} from '../trace.mjs';

const call=(name,args={})=>({function:{name,arguments:args}});
const tool=(...calls)=>({role:'assistant',content:'',tool_calls:calls});
const reviews=call('inspect_reviews'), changes=call('inspect_changes');
const answer=(verdict='mismatch',cause='late_write',next='omit_write')=>({
  role:'assistant',content:JSON.stringify({verdict,cause,next})
});
const simulate=(messages,rows=load('A'),sdk,requests=[])=>runTrace(digest(rows),trace=>
  investigate(rows,async req=>{
    requests.push(req);
    return {message:messages.shift(),prompt_eval_count:12,eval_count:4};
  },trace),sdk);

test('Model chooses tools and gets only requested observations',async()=>{
  const requests=[];
  const r=await simulate([tool(reviews),tool(changes),answer()],load('A'),null,requests);
  assert.deepEqual(r.output.tokens,{input:36,output:12});
  assert.equal(r.output.result.evidence.firstReview.ms,1013);
  assert.equal(r.output.result.evidence.lastWrite.ms,700);
  assert.equal(r.traceId,undefined);
  assert.equal(requests[0].messages.length,2);
  assert.doesNotMatch(JSON.stringify(requests[0].messages),/1013|obsolete|timeline|700/);
  assert.deepEqual(requests[1].tools.map(t=>t.function.name),['inspect_changes']);
  assert.equal(requests[2].format.type,'object');
});
test('Parallel tool decisions are both executed',async()=>{
  const requests=[];
  const r=await simulate([tool(changes,reviews),answer()],load('A'),null,requests);
  assert.deepEqual(r.output.tools,['inspect_changes','inspect_reviews']);
  assert.equal(r.output.modelCalls,2);
  assert.equal(requests[0].tools.length,2);
  assert.equal(requests[1].tools,undefined);
  assert.equal(requests[1].format.type,'object');
  const records=JSON.parse(requests[1].messages.at(-1).content);
  assert.equal(records.firstReview.ms,1013);
  assert.equal(records.firstReview.handler,2);
  assert.equal(records.firstReview.label,1);
  assert.deepEqual(records.appAtReview,{state:2,attached:true});
  assert.deepEqual(r.output.result.evidence.firstReview,load('A')[4]);
  assert.deepEqual(records.changes,load('A').slice(2,4));
  assert.doesNotMatch(JSON.stringify(records),/laterReviews|1400|1761|2149/);
  assert.deepEqual(r.output.result.evidence.final,load('A').at(-1));
  assert.doesNotMatch(JSON.stringify(records),/verdict|cause|obsolete|caseId/);
});
test('Later outcomes do not change the first-click prompt and rounded ties stay visible',async()=>{
  const requests=[];
  for (const rows of [load('A'),load('A').slice(0,5).concat(load('C').at(-1))]) {
    await simulate([tool(reviews,changes),answer()],rows,null,requests);
  }
  assert.deepEqual(requests[1],requests[3]);
  const tied=load('A');
  tied[5].ms=tied[4].ms;
  await simulate([tool(reviews,changes),answer('mismatch','undetermined')],tied,null,requests);
  assert.deepEqual(JSON.parse(requests[5].messages.at(-1).content).changes,tied.slice(2,4).concat(tied[5]));
});
test('The same final evidence is used for either order and for sequential calls',async()=>{
  const results=[];
  for (const batch of [[tool(reviews,changes)],[tool(changes,reviews)],[tool(changes),tool(reviews)],[tool(reviews),tool(changes)]]) {
    const requests=[];
    await simulate([...batch,answer()],load('C'),null,requests);
    results.push(requests.at(-1));
  }
  for (const request of results) assert.deepEqual(request,results[0]);
});
test('No final answer without inspecting clicks, including an abstention',()=>assert.rejects(
  simulate([tool(changes),answer('unknown','undetermined','capture_click')]),/No evidence/));
test('A matching first click needs no further tool and receives no unseen changes',async()=>{
  const requests=[];
  await simulate([tool(reviews),answer('match','none_observed','repeat_control')],load('B'),null,requests);
  assert.ok(requests[1].format);
  assert.equal(requests[1].tools,undefined);
  assert.ok(!Object.hasOwn(JSON.parse(requests[1].messages.at(-1).content),'changes'));
  await assert.rejects(simulate([tool(reviews),tool(changes),answer()],load('B')),/Unexpected tool/);
});
test('The first-click comparison follows measured quantities, including unknown',async()=>{
  for (const [rows,relation,reply] of [
    [load('A'),'unequal',answer()],
    [load('B'),'equal',answer('match','none_observed','repeat_control')],
    [load('D').slice(-1),'absent',answer('unknown','undetermined','capture_click')]
  ]) {
    const requests=[];
    await simulate([tool(reviews,changes),reply],rows,null,requests);
    assert.equal(JSON.parse(requests[1].messages.at(-1).content).firstReviewQuantities,relation);
    assert.doesNotMatch(JSON.stringify(requests[0]),/firstReviewQuantities|1013|1761/);
  }
});
test('An experiment must have an observed target or request missing evidence',async()=>{
  await assert.rejects(simulate([tool(reviews,changes),answer('match','none_observed','omit_write')],load('B')),/Unsupported follow-up/);
  await assert.rejects(simulate([tool(reviews),answer('unknown','undetermined','repeat_control')],load('D').slice(-1)),/Unsupported follow-up/);
  await assert.rejects(simulate([tool(reviews,changes),answer('mismatch','late_write','keep_node')]),/Unsupported follow-up/);
});
test('An overwritten write cannot be the target of an omission experiment',async()=>{
  for (const edit of [
    r=>r.splice(3,1), // only a write before the commit remains
    r=>{r[2].label=1;}, // already stale at acceptance
    r=>{r[3].attached=false;}, // targeting a different node
    r=>r.splice(4,0,{...r[2],ms:800}),
    r=>r.splice(4,0,{...r[5],ms:801}) // later write restores the correct label
  ]) {
    const rows=load('A');
    edit(rows);
    await assert.rejects(simulate([tool(reviews,changes),answer('mismatch','undetermined','omit_write')],rows),
      /Unsupported follow-up/);
  }
});
test('Matching stale handler and label still require an app state check',async()=>{
  const rows=load('A');
  rows[4].handler=1;
  await assert.rejects(simulate([tool(reviews),answer('match','none_observed','repeat_control')],rows),
    /Unsupported follow-up/);
  const run=await simulate([tool(reviews),answer('match','none_observed','check_handler')],rows);
  assert.equal(run.output.result.verdict,'match');
  await assert.rejects(simulate([tool(reviews),answer('mismatch','undetermined','check_handler')],rows),
    /Unsupported verdict/);
});
test('Do not request a missing click when a click is present or repeat a failed control',async()=>{
  for (const next of ['capture_click','repeat_control']) {
    await assert.rejects(simulate([tool(reviews,changes),answer('mismatch','late_write',next)]),
      /Unsupported follow-up/);
  }
});
test('A tied or missing commit, reverted state or stale handler blocks attribution before decoding',async()=>{
  for (const edit of [
    r=>{r[3].ms=r[2].ms;},r=>r.splice(2,1),r=>{r[3].state=1;},
    r=>{r[4].handler=1;r[4].label=2;},r=>{r[3].attached=false;}
  ]) {
    const rows=load('A'),requests=[];
    edit(rows);
    await simulate([tool(reviews,changes),answer('mismatch','undetermined','check_handler')],rows,null,requests);
    assert.deepEqual(requests[1].format.properties.cause.enum,['undetermined']);
    await assert.rejects(simulate([tool(reviews,changes),answer()],rows),/Unsupported cause/);
  }
});
test('Detached nodes block attribution even when the model ignores output constraints',async()=>{
  const rows=load('A');
  rows[4].attached=false;
  const requests=[];
  const r=await simulate([tool(reviews,changes),answer('mismatch','undetermined','keep_node')],rows,null,requests);
  assert.equal(r.output.result.next,'keep_node');
  assert.deepEqual(requests[1].format.properties.cause.enum,['undetermined']);
  await assert.rejects(simulate([tool(reviews,changes),answer()],rows),/Unsupported cause/);
  const ordinary=[];
  await simulate([tool(reviews,changes),answer()],load('A'),null,ordinary);
  assert.deepEqual(ordinary[1].format.properties.cause.enum,['late_write','none_observed','undetermined']);
  assert.ok(!ordinary[1].format.properties.next.enum.includes('keep_node'));
});
test('Parallel investigations retain their own evidence and token totals',async()=>{
  const [bad,good]=await Promise.all([
    simulate([tool(reviews,changes),answer()]),
    simulate([tool(reviews),answer('match','none_observed','repeat_control')],load('D'))
  ]);
  assert.notEqual(bad.run,good.run);
  assert.equal(bad.output.result.evidence.firstReview.label,1);
  assert.equal(good.output.result.evidence.firstReview.label,2);
  assert.deepEqual(good.output.tokens,{input:24,output:8});
});
test('No causal attribution on a missing acceptance, intervening commit or changed state',async()=>{
  for (const edit of [
    rows=>rows.splice(2,1),
    rows=>rows.splice(4,0,{...rows[2],ms:800}),
    rows=>{rows[3].state=1;},
    rows=>{rows[2].label=1;},
    rows=>{rows[3].ms=rows[2].ms;}
  ]) {
    const rows=load('A');
    edit(rows);
    await assert.rejects(simulate([tool(changes,reviews),answer()],rows),/Unsupported cause/);
  }
});
test('A correct label can be established without investigating a cause',async()=>{
  const r=await simulate([tool(reviews),answer('match','none_observed','repeat_control')],load('B'));
  assert.equal(r.output.result.verdict,'match');
});
test('Agent can abstain on missing clicks',async()=>{
  const r=await simulate([tool(reviews),answer('unknown','undetermined','capture_click')],load('A').slice(-1));
  assert.equal(r.output.result.evidence.firstReview,null);
});
test('Reject a claim based on the end alone',()=>assert.rejects(simulate([answer()]),/No evidence/));
test('Reject invented cause',()=>assert.rejects(simulate([tool(reviews),answer()]),/Unsupported cause/));
test('Click mismatch can be reported without attributing it to a write',async()=>{
  const run=await simulate([tool(reviews),answer('mismatch','undetermined','check_handler')]);
  assert.equal(run.output.result.verdict,'mismatch');
  assert.equal(run.output.result.evidence.lastWrite,undefined);
});
test('A handler value inconsistent with committed state blocks attribution',async()=>{
  const rows=load('A');
  rows[4].state=1;
  await assert.rejects(simulate([tool(reviews,changes),answer()],rows),/Unsupported cause/);
});
test('A rounded timestamp tie between tools cannot establish a cause',async()=>{
  const rows=load('A');
  rows[5].ms=rows[4].ms;
  await assert.rejects(simulate([tool(reviews,changes),answer()],rows),/Unsupported cause/);
  const run=await simulate([tool(reviews,changes),answer('mismatch','undetermined')],rows);
  assert.equal(run.output.result.verdict,'mismatch');
});
test('Only the fully supported late-write sequence survives combined conflicting observations',async()=>{
  // Independently perturb each of the 12 necessary observations. Always
  // send the same positive claim, even when the schema would exclude it.
  const perturb=[
    a=>{a[2].state=1;},a=>{a[2].label=1;},a=>{a[2].attached=false;},
    a=>{a[3].label=2;},a=>{a[3].state=1;},a=>{a[3].attached=false;},
    a=>{a[4].attached=false;},a=>{a[4].handler=1;},a=>{a[4].state=1;},
    a=>{a[4].label=2;},a=>{a[2].ms=a[3].ms;},a=>{a[5].ms=a[4].ms;}
  ];
  const base=load('A');
  for (let mask=0;mask<2**perturb.length;mask++) {
    const rows=structuredClone(base),requests=[];
    perturb.forEach((edit,i)=>{if (mask & (1<<i)) edit(rows);});
    const run=simulate([tool(reviews,changes),answer()],rows,null,requests);
    if (mask) await assert.rejects(run,/Unsupported (verdict|cause)/);
    else await run;
    assert.equal(requests[1].format.properties.cause.enum.includes('late_write'),mask===0);
  }
});
test('Reject incorrect verdict',()=>assert.rejects(simulate([tool(reviews),answer('match','none_observed')]),/Unsupported verdict/));
test('Reject unsupported attribution to an attached label',()=>{
  const rows=load('A'); rows[3].attached=false;
  return assert.rejects(simulate([tool(reviews,changes),answer()],rows),/Unsupported cause/);
});
test('Forbid unknown, repeated and parameterized tools',async()=>{
  for (const calls of [[call('shell')],[reviews,reviews],[call('inspect_reviews',{file:'other'})]])
    await assert.rejects(simulate([tool(...calls)]),/Unsupported tool/);
});
test('Missing token counts cannot pass',()=>assert.rejects(
  investigate(load('A'),async()=>({message:tool(reviews)}),(_op,_m,work)=>work(()=>{})),/Missing model data/));
test('Only loopback and no redirects for model requests',async()=>{
  const reply=await ollama({model},async(url,opt)=>{
    assert.equal(url,'http://127.0.0.1:11434/api/chat'); assert.equal(opt.redirect,'error');
    return {ok:true,json:async()=>({done:true,model})};
  });
  assert.equal(reply.done,true);
});
test('Export is opt-in and project matched',()=>{
  const d='https://abcdef@o123.ingest.us.sentry.io/123';
  const env={SENTRY_DSN:d,APPROVED_PROJECT_ID:'123',ALLOW_SENTRY_EXPORT:'synthetic'};
  assert.equal(authorize(env),d);
  for (const bad of [{},{...env,ALLOW_SENTRY_EXPORT:''},{...env,SENTRY_DSN:d+'4'},
    {...env,SENTRY_DSN:d+'.x'}]) assert.throws(()=>authorize(bad));
  for (const bad of ['http://abcdef@o123.ingest.sentry.io/123', d+'/../123', d+'?',d+'#',d+'\n',
    d.replace('abcdef','abcdef:1234'),d.replace('io/','io.example/'),d.replace('io/','io:443/')])
    assert.throws(()=>authorize({...env,SENTRY_DSN:bad}));
});
test('No in-memory receiver cannot enable the network transport',async()=>{
  await assert.rejects(connectMemory(null),/receiver/);
});
test('A drained queue alone cannot establish transport success',()=>{
  const sent={mode:'sentry',queueDrained:true,transactions:1,completed:true,httpStatus:200};
  assert.equal(transportSucceeded(sent),true);
  for (const failure of [{httpStatus:429},{httpStatus:500},{httpStatus:undefined},{transactions:0},
    {queueDrained:false},{completed:false}]) assert.equal(transportSucceeded({...sent,...failure}),false);
});
test('Unexpected or incomplete local model replies fail closed',async()=>{
  for (const change of [{model:'other'},{done:false},{done_reason:'length'},{done_reason:'error'}])
    await assert.rejects(ollama({model},async()=>({ok:true,json:async()=>({done:true,model,...change})})),/Incomplete/);
});
test('Transaction filter removes unrelated spans, request, text, user and stack',()=>{
  const data={'gen_ai.usage.input_tokens':42,'gen_ai.input.messages':'private','review.ms_0':17};
  const e={transaction:'invoke_agent ReviewMoment',contexts:{trace:{data},device:'private'},
    spans:[{description:'chat '+model,data,stacktrace:'private'},{description:'private'}],
    request:'private',user:'private',server_name:'private',extra:'private'};
  const out=sanitize(e);
  assert.doesNotMatch(JSON.stringify(out),/private/);
  assert.equal(out.spans[0].data['gen_ai.usage.input_tokens'],42);
  assert.equal(sanitize({...e,transaction:'private'}),null);
});
test('SDK test double observes nested operations with tokens and timestamps',async()=>{
  const spans=[];let active=0,closed=false;
  const stub={async startSpan(opts,fn){
    spans.push({...opts,depth:active++});
    try {return await fn({spanContext:()=>({traceId:'test-only'}),setAttribute:(k,v)=>opts.attributes[k]=v});}
    finally {active--;}
  },async close(){closed=true;return true;}};
  const r=await simulate([tool(reviews,changes),answer()],load('A'),stub);
  assert.equal(r.traceId,'test-only');assert.ok(closed);
  assert.deepEqual(spans.map(s=>s.depth),[0,1,1,1,1]);
  assert.deepEqual(spans.map(s=>s.op),['gen_ai.invoke_agent','gen_ai.chat','gen_ai.execute_tool','gen_ai.execute_tool','gen_ai.chat']);
  assert.equal(spans[1].attributes['gen_ai.usage.input_tokens'],12);
  assert.equal(spans[2].attributes['review.ms_0'],1013);
});
