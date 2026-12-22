import {load,digest,inspect,compare,loadRecording} from './evidence.mjs';
import {diagnose} from './diagnosis.mjs';
import {investigate,ollama} from './agent.mjs';
import {runTrace,connect,connectMemory,transportSucceeded} from './trace.mjs';

const print=data=>console.log(JSON.stringify(data,null,2));
async function main(args) {
  const [mode,id,flag]=args;
  if (mode==='check' && args.length===1) {
    for (const key of 'ABCD') {
      const rows=load(key);
      print({key,run:digest(rows),...compare(rows)});
    }
    return;
  }
  if (mode==='report' && args.length===3 && id==='recording') {
    const rows=loadRecording(flag);
    return print({run:digest(rows),...diagnose(rows)});
  }
  const rows=load(id);
  if (mode==='report' && args.length===2) return print({run:digest(rows),...diagnose(rows)});
  if (mode==='inspect' && args.length===3) return print(inspect(rows,flag));
  if (mode!=='agent' || !(args.length===2 || (args.length===3 && ['--sentry','--trace'].includes(flag))))
    throw Error('Invalid flags');
  let envelope;
  const sdk=flag==='--sentry' ? await connect(process.env) :
    flag==='--trace' ? await connectMemory(body=>{envelope=body.split('\n').map(line=>JSON.parse(line));}) : undefined;
  let run;
  try {
    run=await runTrace(digest(rows),trace=>investigate(rows,ollama,trace),sdk);
  } catch (error) {
    // Keep failed, sanitized local traces inspectable without printing model text.
    if (envelope) print({run:digest(rows),delivery:'local only',envelope});
    throw error;
  }
  print({...run,envelope});
  if (sdk && !transportSucceeded(run.telemetry)) process.exitCode=1;
}
try { await main(process.argv.slice(2)); }
catch (e) {
  const safe=['Invalid flags','Unknown recording','Unsupported tool','Choose A, B, C or D','Missing model data','Invalid agent output',
    'Unsupported verdict','Unsupported cause','Unsupported follow-up','Unexpected tool calls','No evidence tool used','Unsupported tool call',
    'Only an approved Sentry SaaS project is supported','Separate export approval and matching approved project required',
    'Local model request failed','Incomplete or unexpected model result','Invalid synthetic capture'];
  console.error(safe.includes(e.message)?e.message:'Run failed. Check the local model, SDK installation and export settings.');
  process.exitCode=1;
}
