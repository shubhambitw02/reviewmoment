import { checkAction, assertAction } from '../reviewmoment.mjs';
import { load, inspect } from '../evidence.mjs';

for (const click of inspect(load('A'), 'inspect_reviews')) {
  const sample = { displayed: click.label, handled: click.handler, expected: 2 };
  console.log('Review at ' + click.ms + ' ms', checkAction(sample));
}
const end = load('A').at(-1);
assertAction({ displayed: end.label, handled: end.state, expected: 2 });
console.log('The final state passes. A test that checks only the end misses the first mismatch.');
