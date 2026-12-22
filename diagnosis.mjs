import {inspect} from './evidence.mjs';

// Restrict causality to observations the caller actually acquired. A later
// correction may explain recovery, but cannot cause the first click.
export function assess(seen) {
  const [click=null,...later]=seen.inspect_reviews;
  if (!click) return {click,later,relation:'absent',experiments:['capture_click'],
    limits:['No handler and label pair was captured at Review.']};
  const match=click.handler===click.label;
  const changes=seen.inspect_changes??[];
  const before=changes.filter(r=>r.ms<click.ms);
  const ties=changes.filter(r=>r.ms===click.ms);
  const index=before.findLastIndex(r=>r.event==='accepted');
  const accepted=before[index];
  const window=before.slice(Math.max(index,0));
  const detached=!click.attached || window.some(r=>!r.attached);
  const stable=click.state===2 && click.handler===2 && window.every(r=>r.state===2);
  const limits=[];
  if (click.handler!==click.state) limits.push('The handler disagrees with committed state at Review.');
  if (click.state!==2) limits.push('The requested quantity was not committed at Review.');
  if (detached) limits.push('The original text node was disconnected during the observation window.');
  if (!match) {
    if (!seen.inspect_changes) limits.push('The change history was not inspected.');
    else if (!accepted) limits.push('No acceptance was recorded before Review.');
    else {
      if (accepted.state!==2 || accepted.label!==2)
        limits.push('State and label did not both show two at the latest acceptance.');
      if (window.slice(1).some(r=>r.state!==2))
        limits.push('Committed state changed after acceptance.');
      if (window.at(-1).event!=='write' || window.at(-1).label!==click.label)
        limits.push('No surviving write after the latest acceptance explains the clicked label.');
    }
    if (ties.length) limits.push('A change and Review share a rounded timestamp. Their order is unknown.');
  }
  // Suppress the entire uninterrupted suffix. A redundant write can
  // reproduce the fault by itself. A corrective write resets the suffix.
  let start=window.length;
  if (!match && !detached && stable && accepted?.label===2) {
    while (start>1 && window[start-1].event==='write' && window[start-1].label===click.label) start--;
  }
  const targets=window.slice(start);
  if (targets.length && targets[0].ms===window[start-1].ms)
    limits.push('The first divergent write and preceding observation share a rounded timestamp.');
  const experiments=['check_handler'];
  if (detached) experiments.push('keep_node');
  if (match && click.handler===2 && click.state===2) experiments.push('repeat_control');
  if (targets.length) experiments.unshift('omit_write');
  return {click,later,relation:match?'equal':'unequal',experiments,detached,limits,targets,
    accepted,after:seen.inspect_changes?.filter(r=>r.ms>click.ms),observations:seen.inspect_changes?window.concat(ties):undefined,
    changes:!match && seen.inspect_changes ? window.concat(ties) : undefined,
    attribution:targets.length && !limits.length ? {accepted,lastWrite:targets.at(-1)} : undefined};
}

const tests={
  capture_click:['Record the handler, committed state and DOM label together on the first Review.',
    'Only the click sample can resolve whether the handler and label agreed.'],
  keep_node:['Repeat the same schedule with in-place text edits, preserving the original node.',
    'If disagreement persists, node replacement alone cannot explain it.'],
  check_handler:['Repeat with commit order, state, handler and DOM label sampled together at Review.',
    'A handler that differs from state implicates the app path. A correct handler with stale text points to the display path.'],
  repeat_control:['Repeat the same schedule and compare both Review events separately.',
    'A later mismatch would identify a different failure window.'],
  omit_write:['Suppress the listed writes together, keeping all other events and click timing fixed.',
    'Agreement supports this write mechanism. A persistent mismatch requires another explanation.']
};

export function explain(facts,{cause,next},end) {
  const {click,later,limits,targets=[],observations,attribution}=facts;
  const mismatch=click && click.handler!==click.label;
  const [action,interpretation]=tests[next];
  const reasons=[...limits];
  if (cause==='undetermined' && !reasons.length) reasons.push('The investigator withheld attribution.');
  if (later.some(r=>r.handler!==r.label))
    reasons.push('A later Review shows disagreement. The verdict covers only the first click.');
  const alternative=!click?'The final label could hide an earlier transient error.'
    : !mismatch?'The handler and label can agree while both differ from the requested quantity.'
    : facts.detached?'A replacement node may have retained old text even if the app committed correctly.'
    : click.handler!==click.state?'A stale handler may have read an older application value.'
    : 'An unobserved render or another DOM writer could have changed the label.';
  return {
    expected:'Request two items. At the first Review, state, handler and DOM label should all be two.',
    observed:click?{ms:click.ms,state:click.state,handler:click.handler,label:click.label,
      requestSatisfied:[click.state,click.handler,click.label].every(n=>n===2)}:null,
    laterReviews:later.map(({ms,handler,label})=>({ms,handler,label})),
    final:{ms:end.ms,state:end.state,label:end.label},
    relevantChanges:observations,changesAfterReview:facts.after,
    finding:!click?'No first click was observed.':!mismatch?'The handler and label agreed at the first click.'
      :cause==='late_write' && attribution
        ?'The label diverged at '+targets[0].ms+' ms. State stayed at two and the handler read two at Review.'
        :'The first click disagreed. Its cause remains unresolved.',
    limits:reasons,alternative,
    experiment:{action,interpretation,executed:false,
      ...(next==='omit_write'?{writeTimesMs:targets.map(r=>r.ms)}:{})}
  };
}

// Transparent, zero-inference baseline for the bounded fixture vocabulary.
export function diagnose(rows) {
  const seen={inspect_reviews:inspect(rows,'inspect_reviews'),inspect_changes:inspect(rows,'inspect_changes')};
  const facts=assess(seen);
  const verdict={absent:'unknown',equal:'match',unequal:'mismatch'}[facts.relation];
  const cause=verdict==='match'?'none_observed':facts.attribution?'late_write':'undetermined';
  const next=['capture_click','keep_node','omit_write','repeat_control','check_handler']
    .find(n=>facts.experiments.includes(n));
  const result={verdict,cause,next};
  return {result,report:explain(facts,result,rows.at(-1))};
}
