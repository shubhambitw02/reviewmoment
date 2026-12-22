import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const eventMap = new Map([
  ['pending', 'start'], ['translated','write'], ['fresh','write'], ['obsolete','write'],
  ['current','write'], ['accepted','accepted'], ['review','review'], ['end','end'],
  ['noLate',null], ['noCurrent',null]
]);
function requireEvidence(ok) {
  if (!ok) throw Error('Invalid synthetic capture');
}
function quantity(text) {
  const m = typeof text === 'string' && /^(?:•\s*)?([12]) (?:items?|Artikel)$/.exec(text);
  requireEvidence(m);
  return Number(m[1]);
}

// Only numbers and a short vocabulary cross the browser boundary.
export function project({timeline, decisions, errors}) {
  requireEvidence(errors?.length === 0 && Array.isArray(timeline) && Array.isArray(decisions));
  let click = 0;
  const rows = [];
  for (const {ms,tag,q,view,live} of timeline) {
    requireEvidence(eventMap.has(tag));
    const event = eventMap.get(tag);
    if (!event) continue;
    const row = {ms,event,state:q,label:quantity(view),attached:live};
    if (event === 'review') {
      const entry = decisions[click++];
      requireEvidence(Array.isArray(entry) && entry.length === 2 && quantity(entry[1]) === row.label);
      row.handler = entry[0];
    }
    rows.push(row);
  }
  requireEvidence(click === decisions.length && click === 2);
  return validate(rows);
}

export function validate(rows) {
  requireEvidence(Array.isArray(rows) && rows.length > 0 && rows.length <= 16);
  let prior = -1;
  for (const r of rows) {
    const {ms,event,state,label,attached} = r;
    requireEvidence(Number.isSafeInteger(ms) && ms >= 0 && ms >= prior && ms < 60000);
    prior = ms;
    requireEvidence(['start','write','accepted','review','end'].includes(event));
    requireEvidence([1,2].includes(state) && [1,2].includes(label) && typeof attached === 'boolean');
    const safe = {ms,event,state,label,attached};
    if (event === 'review') {
      requireEvidence([1,2].includes(r.handler));
      safe.handler = r.handler;
    }
    requireEvidence(isDeepStrictEqual(r,safe));
  }
  requireEvidence(rows.at(-1).event === 'end' && rows.filter(x=>x.event==='end').length === 1);
  return rows;
}
export function load(id) {
  if (!['A','B','C','D'].includes(id)) throw Error('Choose A, B, C or D');
  return validate(JSON.parse(readFileSync(new URL('./evidence/'+id+'.json',import.meta.url),'utf8')));
}
// Derive optional scenarios from the synthetic fixture schedule. These
// are examples, not additional browser captures or live observations.
export const recordingIds=Object.freeze(['A','B','C','D','early','detached','duplicate','second-only','neither','interleaved']);
export function loadRecording(id) {
  if (!recordingIds.includes(id)) throw Error('Unknown recording');
  if (id.length === 1) return load(id);
  if (id === 'neither') return load('D');
  const rows=load('A');
  const stale=rows[3];
  const correction=rows[5];
  switch (id) {
    case 'early':
      rows.splice(5,1);
      rows[4].label=2;
      rows.splice(4,0,{...correction,ms:800});
      break;
    case 'detached':
      for (const row of rows.slice(1)) row.attached=false;
      rows[2].label=1;
      break;
    case 'duplicate':
      rows.splice(4,0,{...stale,ms:880});
      break;
    case 'second-only':
      stale.ms=880;
      break;
    case 'interleaved':
      rows.splice(4,0,{...correction,ms:790},{...stale,ms:880});
      break;
  }
  return validate(rows);
}
export const digest = rows => createHash('sha256').update(JSON.stringify(validate(rows))).digest('hex').slice(0,16);
export const tools = {
  inspect_reviews: 'Review clicks with state, label, attachment and handler.',
  inspect_changes: 'App commits and translation writes with text node attachment.'
};
export function inspect(rows,name) {
  validate(rows);
  if (name === 'inspect_reviews') return rows.filter(r=>r.event==='review');
  if (name === 'inspect_changes') return rows.filter(r=>['start','accepted','write'].includes(r.event));
  throw Error('Unsupported tool');
}
export function compare(rows) {
  const clicks = inspect(rows,'inspect_reviews');
  const end = rows.at(-1);
  return {
    finalMismatch: end.state !== end.label,
    firstReview: !clicks.length ? 'unknown' : clicks[0].handler === clicks[0].label ? 'match' : 'mismatch',
    clicks: clicks.map(({ms,handler,label})=>({ms,handler,label}))
  };
}
