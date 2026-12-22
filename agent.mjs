import {inspect,tools,validate} from './evidence.mjs';

import {assess,explain} from './diagnosis.mjs';

export const model = process.env.REVIEW_MODEL ?? 'qwen3:4b';
if (!['qwen3:4b','qwen3.5:9b-q4_K_M'].includes(model))
  throw Error('Unsupported local model');
const keys = Object.keys(tools);
const verdicts = ['match','mismatch','unknown'];
const causes = ['late_write','none_observed','undetermined'];
const next = ['omit_write','check_handler','repeat_control','capture_click','keep_node'];
const schema = {
  type:'object', additionalProperties:false,
  properties:{
    verdict:{type:'string',enum:verdicts},
    cause:{type:'string',enum:causes},
    next:{type:'string',enum:next}
  },
  required:['verdict','cause','next']
};
const task='Cart requested 2. Investigate first Review handler vs label and possible late write.';
const plan=task+' Request click and change evidence together in one tool batch.';
const diagnose=[
  'Return JSON with verdict, cause, next. Compare first Review handler vs label. Equal means match, unequal means mismatch, absent means unknown.',
  'Use late_write only after acceptance of 2 then a divergent write with state and handler still 2. none_observed only for match.',
  'Choose an isolating experiment: omit_write tests a suspect write, check_handler tests inconsistent app state, repeat_control for clean clicks, keep_node for detachment.'
].join(' ');

function decisionRequest(seen) {
  const {click,relation,changes,experiments,attribution,detached}=assess(seen);
  // Keep the two values being compared together. Committed state is
  // context for the cause and experiment, never an operand of this test.
  const firstReview=click && {ms:click.ms,handler:click.handler,label:click.label};
  const evidence={changes,firstReview,firstReviewQuantities:relation,
    appAtReview:click ? {state:click.state,attached:click.attached} : undefined};
  if (detached) evidence.limitations=['Original node detached. keep_node tests editing in place.'];
  // Never require a positive causal claim. Abstention is always possible.
  const allowed=attribution?causes:relation==='equal'?['none_observed','undetermined']:['undetermined'];
  const properties={...schema.properties,cause:{type:'string',enum:allowed},
    next:{type:'string',enum:experiments}};
  return {format:{...schema,properties},messages:[
    {role:'system',content:diagnose},{role:'user',content:JSON.stringify(evidence)}
  ]};
}

export function readUsage(reply) {
  const {prompt_eval_count:input,eval_count:output,prompt_eval_cached_count:cached}=reply;
  if (![input,output].every(n=>Number.isSafeInteger(n) && n>=0)) return;
  return {input,output,...(Number.isSafeInteger(cached) && cached>=0 && cached<=input ? {cached} : {})};
}

function recordUsage(set,usage) {
  if (!usage) return;
  set('gen_ai.usage.input_tokens',usage.input);
  set('gen_ai.usage.output_tokens',usage.output);
  if (usage.cached!==undefined) set('gen_ai.usage.cache_read.input_tokens',usage.cached);
}

export async function ollama(request,send=fetch) {
  const res = await send('http://127.0.0.1:11434/api/chat',{
    method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(request),signal:AbortSignal.timeout(model==='qwen3:4b' ? 90000 : 180000)
  });
  if (!res.ok) throw Error('Local model request failed');
  const data = await res.json();
  if (data?.model!==model || data.done!==true) throw Error('Incomplete or unexpected model result');
  if (data.done_reason!=null && data.done_reason!=='stop') {
    const error=Error('Incomplete or unexpected model result');
    // Never retain the partial content. Preserve measured work for failed spans.
    error.usage=readUsage(data);
    throw error;
  }
  return data;
}

function checkAnswer(content,seen,end) {
  let a;
  try { a=JSON.parse(content); } catch { throw Error('Invalid agent output'); }
  if (!a || !verdicts.includes(a.verdict) || !causes.includes(a.cause) ||
      !next.includes(a.next) || Object.keys(a).length !== 3) throw Error('Invalid agent output');
  const facts=assess(seen);
  const {click,attribution,experiments}=facts;
  const measured = !click ? 'unknown' : click.handler === click.label ? 'match' : 'mismatch';
  if (a.verdict !== measured || (a.cause === 'none_observed' && measured !== 'match'))
    throw Error('Unsupported verdict');
  const evidence = {firstReview:click,final:end};
  if (a.cause === 'late_write') {
    if (!attribution) throw Error('Unsupported cause');
    Object.assign(evidence,attribution);
  }
  if (!experiments.includes(a.next)) throw Error('Unsupported follow-up');
  return {result:{...a,evidence},report:explain(facts,a,end)};
}

export async function investigate(rows,chat,trace) {
  const end=validate(rows).at(-1);
  const messages=[{role:'system',content:plan},{role:'user',content:'Final sample: '+JSON.stringify(end)}];
  const seen=Object.create(null);
  const totals={input:0,output:0};
  for (let turn=1;turn<=3;turn++) {
    const available = keys.filter(name=>!Object.hasOwn(seen,name));
    const first=seen.inspect_reviews?.[0];
    const ready=!available.length || (seen.inspect_reviews && (!first || first.handler===first.label));
    // Rebuild the decision from just the observations the model requested.
    // Keep the original records for validation and trace timestamps.
    const request={model,stream:false,think:false,options:{temperature:0,num_predict:96},
      ...(ready?decisionRequest(seen):{
        messages:[...messages],
        tools:available.map(name=>({type:'function',function:{name,description:tools[name],
          parameters:{type:'object',properties:{},additionalProperties:false}}}))
      })};
    const msg=await trace('chat',model,async set=>{
      let reply;
      try { reply=await chat(request); }
      catch (error) {
        if (error?.usage) recordUsage(set,readUsage({prompt_eval_count:error.usage.input,
          eval_count:error.usage.output,prompt_eval_cached_count:error.usage.cached}));
        throw error;
      }
      const {message,model:responseModel}=reply;
      const usage=readUsage(reply);
      recordUsage(set,usage);
      if (responseModel===model) set('gen_ai.response.model',responseModel);
      if (message?.role!=='assistant' || typeof message.content!=='string' ||
          !usage?.input || !usage.output) throw Error('Missing model data');
      totals.input+=usage.input; totals.output+=usage.output;
      return message;
    });
    const calls=msg.tool_calls??[];
    if (!Array.isArray(calls) || calls.length>(ready?0:available.length)) throw Error('Unexpected tool calls');
    if (!calls.length) {
      if (!seen.inspect_reviews) throw Error('No evidence tool used');
      const {result,report}=checkAnswer(msg.content,seen,end);
      return {result,report,modelCalls:turn,tools:Object.keys(seen),tokens:totals};
    }
    messages.push({role:'assistant',content:msg.content,tool_calls:calls});
    for (const c of calls) {
      const name=c?.function?.name, args=c?.function?.arguments;
      if (!available.includes(name) || Object.hasOwn(seen,name) || !args ||
          typeof args!=='object' || Array.isArray(args) || Object.keys(args).length) throw Error('Unsupported tool call');
      seen[name]=await trace('execute_tool',name,async set=>{
        const records=inspect(rows,name);
        set('review.observations',records.length);
        records.forEach((r,i)=>set('review.ms_'+i,r.ms));
        return records;
      });
      messages.push({role:'tool',tool_name:name,content:JSON.stringify(seen[name])});
    }
  }
  throw Error('Model budget exceeded');
}
