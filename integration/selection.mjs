// A second, separate set. Keep refusals in the denominator.
import {chooseControl} from '../control.mjs';
const probes=[
  ['What if we sent the right number at the usual instant, with no other edits to the schedule?', 'current_value'],
  ['Can we see what happens if we ignore the obsolete message altogether and still process the following one?', 'skip_write'],
  ['Show the run in which we let the initial error stand forever by disabling recovery.', 'skip_repair'],
  ['Keep the first bad edit but make recovery finish while the user is still deciding to click.', 'earlier_repair'],
  ['I want to try a different font size on the cart button.', null],
  ['What if the server rejected the cart update instead of accepting it?',null]
];
for (const [question,expected] of probes) {
  try {
    const result=await chooseControl(question);
    console.log(JSON.stringify({question,expected,...result}));
    if (result.tool!==expected) process.exitCode=1;
  } catch {
    console.log(JSON.stringify({question,expected,error:'Control investigation failed'}));
    process.exitCode=1;
  }
}
