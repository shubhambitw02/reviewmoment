import test from 'node:test';
import assert from 'node:assert/strict';
import {checkAction, assertAction} from '../reviewmoment.mjs';
import {loadRecording, recordingIds, compare} from '../evidence.mjs';
import {diagnose} from '../diagnosis.mjs';
import {contrast} from '../control.mjs';

test('Can detect a stale display or a stale handler separately', () => {
  assert.deepEqual(checkAction({displayed: 1, handled: 2, expected: 2}),
    {matches: false, displayedAsExpected: false, handledAsExpected: true});
  assert.deepEqual(checkAction({displayed: 'large', handled: 'small', expected: 'large'}),
    {matches: false, displayedAsExpected: true, handledAsExpected: false});
});

test('Agreement alone does not establish correctness', () => {
  const sample = {displayed: false, handled: false, expected: true};
  assert.equal(checkAction(sample).matches, true);
  assert.throws(() => assertAction(sample), /expectation/);
  assert.doesNotThrow(() => assertAction({...sample, expected: false}));
});

test('Optional expectation, empty strings and zero are handled explicitly', () => {
  for (const value of ['', false, 0, -1.5]) {
    assert.deepEqual(checkAction({displayed: value, handled: value}), {matches:true});
    assertAction({displayed:value, handled:value, expected:value});
  }
});

test('No implicit coercion or accidental matches on missing values', () => {
  for (const v of [null, undefined, NaN, Infinity, {}, [], 1n]) {
    assert.throws(() => checkAction({displayed:v, handled:v}), TypeError);
  }
  assert.throws(() => checkAction({displayed:0, handled:'0'}), TypeError);
  assert.throws(() => checkAction({displayed:0, handled:0, expected:undefined}), TypeError);
  assert.throws(() => checkAction(null), TypeError);
});

test('Results and errors do not echo input strings', () => {
  const s = {displayed:'hidden-a', handled:'hidden-b', expected:'hidden-c'};
  assert.doesNotMatch(JSON.stringify(checkAction(s)), /hidden/);
  assert.throws(() => assertAction(s), e => /differ/.test(e.message) && !/hidden/.test(e.message));
});

test('A later correction never masks an earlier failure', () => {
  const [first, second] = compare(loadRecording('A')).clicks;
  const check = c => assertAction({displayed:c.label, handled:c.handler, expected:2});
  assert.throws(() => check(first), /differ/);
  assert.doesNotThrow(() => check(second));
});

test('All fixture scenarios validate and stay independent', () => {
  for (const name of recordingIds) {
    const rows = loadRecording(name);
    assert.equal(diagnose(rows).result.verdict, compare(rows).firstReview);
    rows[0].label=2;
    assert.equal(loadRecording(name)[0].label,1);
  }
  assert.throws(() => loadRecording('../A'), /Unknown/);
  assert.equal(diagnose(loadRecording('detached')).result.cause, 'undetermined');
  assert.deepEqual(diagnose(loadRecording('duplicate')).report.experiment.writeTimesMs,[700,880]);
  assert.deepEqual(diagnose(loadRecording('interleaved')).report.experiment.writeTimesMs,[880]);
});

test('Removing recovery changes the end, moving it changes the first click', () => {
  for (const key of ['earlier_repair','skip_write','current_value','skip_repair']) {
    const r=contrast(key);
    assert.equal(r.firstClickChanged,key!=='skip_repair');
    assert.equal(r.endMismatchChanged,key==='skip_repair');
  }
});
