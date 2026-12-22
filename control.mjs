// Local only. Compare synthetic scenarios without running a browser.
// Developers who already know which intervention they want can skip inference.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {compare,digest,loadRecording} from './evidence.mjs';
import {model,ollama,readUsage} from './agent.mjs';

const controls={
  skip_write:['D','Remove the obsolete translation step. Leave the correction scheduled.'],
  current_value:['B','Keep the same translation schedule and write the current quantity instead of the stale value.'],
  skip_repair:['C','Omit the later corrective update. Leave the stale write in place.'],
  earlier_repair:['early','Move the correction before Review. Keep both translations.']
};
const summarize=rows=>({run:digest(rows),...compare(rows),
  changes:rows.filter(r=>r.event==='accepted'||r.event==='write').map(({ms,event,state,label})=>({ms,event,state,label}))});

export function contrast(name) {
  if (!Object.hasOwn(controls,name)) throw Error('Unknown control');
  const [id,intervention]=controls[name];
  const original=summarize(loadRecording('A')),control=summarize(loadRecording(id));
  return {tool:name,intervention,original,control,
    firstClickChanged:original.firstReview!==control.firstReview,
    endMismatchChanged:original.finalMismatch!==control.finalMismatch};
}

// There is no gold answer, case key, timing or observed control outcome in
// this request. A bounded selector requests one read-only comparison.
export async function chooseControl(question,chat=ollama) {
  if (typeof question!=='string'||!question.trim()||question.length>400||/[\x00-\x1f]/.test(question))
    throw Error('Expected one short synthetic question');
  const request={model,stream:false,think:false,options:{temperature:0,num_predict:96},
    messages:[{role:'system',content:[
      'Map a developer question about a two-item cart to ONE controlled intervention.',
      'Timeline: a delayed translation writes the old quantity ONE, the tester clicks Review, a repair writes TWO, then Review is clicked again.',
      'Classify the requested modification, never predict the outcome.',
      'A: change the payload from one to two at the same time. Both messages are delivered on the original schedule.',
      'B: drop the old translation entirely. Only the subsequent correction runs.',
      'C: deliver the correction sooner, before the click. Keep the stale write.',
      'D: eliminate the subsequent correction so the stale display can persist through the second click.',
      'E: unclear, unrelated, multiple changes or no applicable option.',
      'First quote the words identifying the requested intervention, then give its letter.'
    ].join('\\n')},{role:'user',content:question}],
    format:{type:'object',properties:{phrase:{type:'string',maxLength:140},
      option:{type:'string',enum:['A','B','C','D','E']}},
      required:['phrase','option'],additionalProperties:false}};
  const reply=await chat(request),usage=readUsage(reply);
  if (!usage?.input||!usage.output||reply.message?.role!=='assistant'||reply.message.tool_calls?.length)
    throw Error('Invalid control reply');
  let choice;
  try {choice=JSON.parse(reply.message.content);} catch {throw Error('Invalid control reply');}
  const options={A:'current_value',B:'skip_write',C:'earlier_repair',D:'skip_repair',E:null};
  if (typeof choice?.option!=='string'||!Object.hasOwn(options,choice.option)||
      typeof choice.phrase!=='string'||Object.keys(choice).length!==2) throw Error('Invalid control reply');
  const name=options[choice.option];
  if (!name) return {model,usage,tool:null,reason:'No control selected'};
  return {model,usage,...contrast(name)};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length!==3) throw Error();
    const name=process.argv[2];
    const report=name==='ask'?await chooseControl(readFileSync(0,'utf8').trim()):contrast(name);
    console.log(JSON.stringify(report,null,2));
    if (!report.tool) process.exitCode=1;
  } catch {
    console.error('Control unavailable. Use a listed control or ask with one short synthetic question on stdin and an isolated local model.');
    process.exitCode=1;
  }
}
