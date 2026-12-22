import {chooseControl} from '../control.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const source=createHash('sha256');
for (const file of ['../control.mjs','./controls.mjs','../agent.mjs','../evidence.mjs'])
  source.update(readFileSync(new URL(file,import.meta.url)));
console.log(JSON.stringify({source:source.digest('hex')}));
const cases=[
  ['Could the bug disappear if the old response were discarded entirely?', 'skip_write'],
  ['Was the eventual repair the reason a final check missed the problem? Remove just that repair.', 'skip_repair'],
  ['Could an on-time correction prevent the first incorrect click without dropping any edit?', 'earlier_repair'],
  ['Is the incorrect quantity itself responsible? Keep all update times unchanged and translate two.', 'current_value'],
  ['The late response can be cancelled, but the recovery path must still run. Which comparison fits?', 'skip_write'],
  ['The second update can be rescheduled but neither translation can be disabled. Test a faster recovery.', 'earlier_repair'],
  ['I want both messages at their original times. Can an up-to-date first payload still trigger it?', 'current_value'],
  ['What would the second click show if the cart never caught up after the stale translation?', 'skip_repair']
];
for (const [question,expected] of cases) {
  try {
    const result=await chooseControl(question);
    console.log(JSON.stringify({question,expected,...result}));
    if (result.tool!==expected) process.exitCode=1;
  } catch {
    console.log(JSON.stringify({question,expected,error:'Control investigation failed'}));
    process.exitCode=1;
  }
}
