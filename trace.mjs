import {model} from './agent.mjs';
import {tools} from './evidence.mjs';

const agent = 'ReviewMoment';
const names = new Set(['invoke_agent '+agent,'chat '+model,...Object.keys(tools).map(t=>'execute_tool '+t)]);
const allowed = new Set(['gen_ai.operation.name','gen_ai.agent.name','gen_ai.provider.name',
  'gen_ai.request.model','gen_ai.response.model','gen_ai.tool.name','gen_ai.usage.input_tokens','gen_ai.usage.output_tokens',
  'gen_ai.usage.cache_read.input_tokens',
  'review.run','review.observations','sentry.op','sentry.origin','sentry.source']);
const clean = data=>Object.fromEntries(Object.entries(data??{}).filter(([key,v])=>
  (allowed.has(key)||/^review\.ms_\d+$/.test(key)) && ['string','number','boolean'].includes(typeof v)));
function base(span) {
  const {trace_id,span_id,parent_span_id,op,status,origin}=span;
  return {trace_id,span_id,parent_span_id,op,status,origin,data:clean(span.data)};
}
export function sanitize(e) {
  if (e.transaction!=='invoke_agent '+agent || !e.contexts?.trace) return null;
  const {type,event_id,timestamp,start_timestamp,transaction,platform}=e;
  return {type,event_id,timestamp,start_timestamp,transaction,platform,environment:'synthetic',
    contexts:{trace:base(e.contexts.trace)},
    spans:(e.spans??[]).filter(s=>names.has(s.description)).map(s=>({
      ...base(s),description:s.description,start_timestamp:s.start_timestamp,timestamp:s.timestamp
    }))};
}
export function authorize(env) {
  if (env.ALLOW_SENTRY_EXPORT!=='synthetic' || !env.SENTRY_DSN || !/^\d+$/.test(env.APPROVED_PROJECT_ID))
    throw Error('Separate export approval and matching approved project required');
  // Match the literal input. URL normalization and the SDK's DSN parser differ.
  const match=/^https:\/\/[a-fA-F0-9]+@o\d+\.ingest(?:\.[a-z]+)?\.sentry\.io\/(\d+)$/.exec(env.SENTRY_DSN);
  if (!match)
    throw Error('Only an approved Sentry SaaS project is supported');
  if (match[1]!==env.APPROVED_PROJECT_ID) throw Error('Separate export approval and matching approved project required');
  return env.SENTRY_DSN;
}

export const connect = async env=>initialize(authorize(env));
export async function connectMemory(receive) {
  if (typeof receive!=='function') throw Error('Missing in-memory receiver');
  return initialize('https://abcdef@o0.ingest.sentry.io/1',receive);
}

async function initialize(dsn,receive) {
  const sdk=await import('@sentry/node');
  const report={mode:receive?'memory':'sentry',transactions:0};
  const transport=options=>{
    const target=receive ? sdk.createTransport(options,async ({body})=>{
      receive(body);
      return {};
    }) : sdk.makeNodeTransport(options);
    return {
      flush:target.flush,
      async send(envelope) {
        const [,items]=envelope;
        if (report.transactions || items.length!==1 || items[0][0].type!=='transaction' ||
            items[0][1].transaction!=='invoke_agent '+agent) return {};
        report.transactions++;
        const response=await target.send(envelope);
        if (!receive) report.httpStatus=response.statusCode;
        report.completed=true;
        return response;
      }
    };
  };
  sdk.init({dsn,environment:'synthetic',tracesSampleRate:1,defaultIntegrations:false,
    transport,includeServerName:false,release:'synthetic',spotlight:false,debug:false,
    sendDefaultPii:false,sendClientReports:false,enableLogs:false,
    beforeSend:()=>null,beforeSendTransaction:sanitize});
  return {startSpan:sdk.startSpan,close:sdk.close,report};
}

export async function runTrace(run,fn,sdk) {
  const spans=[];
  let traceId;
  async function trace(op,subject,work) {
    const name=op+' '+subject;
    if (!names.has(name)) throw Error('Unknown span');
    const attributes={'gen_ai.operation.name':op,'gen_ai.agent.name':agent,'review.run':run};
    if (op==='chat') Object.assign(attributes,{'gen_ai.request.model':model,'gen_ai.provider.name':'ollama'});
    if (op==='execute_tool') attributes['gen_ai.tool.name']=subject;
    const entry={name};
    spans.push(entry);
    const perform=async span=>{
      if (span && op==='invoke_agent') traceId=span.spanContext().traceId;
      const start=performance.now();
      try {return await work((key,value)=>span?.setAttribute(key,value));}
      finally {entry.elapsedMs=Math.round((performance.now()-start)*100)/100;}
    };
    if (!sdk) return perform();
    const options={op:'gen_ai.'+op,name,attributes};
    if (op==='invoke_agent') options.parentSpan=null;
    return sdk.startSpan(options,perform);
  }
  let output,telemetry;
  try {
    output=await trace('invoke_agent',agent,()=>fn(trace));
  } finally {
    if (sdk) {
      const queueDrained=await sdk.close(8000);
      const report=sdk.report;
      telemetry={queueDrained,...report,
        delivery:report?.mode==='sentry'?'unverified - check Sentry':'local only'};
      if (!output) console.error(JSON.stringify({traceId,...telemetry}));
    }
  }
  return {run,output,spans,traceId,telemetry};
}

export function transportSucceeded({queueDrained,completed,transactions,mode,httpStatus}) {
  return queueDrained && completed===true && transactions===1 &&
    (mode==='memory' || (mode==='sentry' && httpStatus>=200 && httpStatus<300));
}
