import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseControl,contrast} from '../control.mjs';
const reply=content=>async()=>({prompt_eval_count:15,eval_count:9,
  message:{role:'assistant',content:JSON.stringify(content)}});

test('Control selector rejects unsupported choices, extra content, empty questions and extra calls',async()=>{
  for (const content of [null,{option:'Z',phrase:'x'},{option:'A',phrase:'x',extra:'data'},
    {option:'constructor',phrase:'x'},{option:'A',phrase:5}])
    await assert.rejects(chooseControl('synthetic',reply(content)),/Invalid control/);
  await assert.rejects(chooseControl('',reply(null)),/Expected/);
  await assert.rejects(chooseControl('a'.repeat(401),reply(null)),/Expected/);
  await assert.rejects(chooseControl('synthetic',async()=>({prompt_eval_count:2,eval_count:8,
    message:{role:'assistant',content:'{}',tool_calls:[{}]}})),/Invalid control/);
  assert.throws(()=>contrast('../private'),/Unknown control/);
});

test('An abstention returns no fabricated comparison or echoed input',async()=>{
  const r=await chooseControl('synthetic',reply({option:'E',phrase:'private'}));
  assert.equal(r.tool,null);
  assert.doesNotMatch(JSON.stringify(r),/private|synthetic|firstClickChanged/);
});
