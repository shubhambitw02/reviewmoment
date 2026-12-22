// Run in the action handler, before any await, rerender or state update.
// The result contains comparisons only. This module performs no I/O.
function valid(value) {
  return typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value);
}

/**
 * Compare normalized, same-type values at one decision point.
 * @param {{displayed: string|number|boolean, handled: string|number|boolean,
 *          expected?: string|number|boolean}} sample
 * @returns {{matches: boolean, displayedAsExpected?: boolean, handledAsExpected?: boolean}}
 */
export function checkAction(sample) {
  if (!sample || typeof sample !== 'object') throw new TypeError('Expected a sample object');
  const {displayed, handled, expected} = sample;
  const withExpected = Object.hasOwn(sample, 'expected');
  const values = withExpected ? [displayed, handled, expected] : [displayed, handled];
  if (!values.every(value => valid(value) && typeof value === typeof handled)) {
    throw new TypeError('Use the same type for each value: string, boolean or finite number');
  }
  const result = {matches: displayed === handled};
  if (withExpected) {
    result.displayedAsExpected = displayed === expected;
    result.handledAsExpected = handled === expected;
  }
  return result;
}

/** Fail a UI test on disagreement or a violation of the supplied expectation. */
export function assertAction(sample) {
  const result = checkAction(sample);
  if (!result.matches) throw new Error('Displayed and handled values differ at the action');
  if (result.handledAsExpected === false) throw new Error('Both values differ from the expectation');
}
