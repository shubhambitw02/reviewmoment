// Optional modern Chromium runner. Run only in an isolated disposable environment.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {project,load} from '../evidence.mjs';
import {isDeepStrictEqual} from 'node:util';

const id=process.argv[2];
const saved=load(id);
const variant=process.argv[3];
if (process.argv.length>4 || (variant!==undefined &&
    (id!=='A' || !['early','detached','duplicate','second-only','neither','interleaved'].includes(variant))))
  throw Error('Unsupported control');
const fixture=readFileSync(new URL('./fixture.js',import.meta.url),'utf8');
const bundle=await build({
  stdin:{contents:`import * as R from 'react';import * as C from 'react-dom/client';import * as D from 'react-dom';
    window.caseId=${JSON.stringify(id)};
    window.variant=${JSON.stringify(variant)};
    ${fixture}`,resolveDir:fileURLToPath(new URL('.',import.meta.url))},
  platform:'browser',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'}
});
const browser=await chromium.launch({chromiumSandbox:true,executablePath:process.env.REVIEW_CHROMIUM || undefined});
try {
  const page=await browser.newPage({viewport:{width:640,height:480},offline:true,serviceWorkers:'block'});
  await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><title>Demo</title><style>body{margin:0;font:16px sans-serif}.line{height:34px;display:flex;gap:4px}button{width:120px;height:36px;margin:4px}</style><main id="main"></main>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const button=page.getByRole('button',{name:'Review'});
  for (const deadline of [1000,1750]) {
    await page.evaluate(ms=>new Promise(resolve=>setTimeout(resolve,Math.max(0,window.reviewStart+ms-performance.now()))),deadline);
    await button.click({timeout:350});
  }
  await page.waitForFunction(()=>document.title==='DONE'||document.title==='ERR',null,{timeout:5000});
  const rows=project(await page.evaluate(()=>window.capture));
  const values=rs=>rs.map(({ms,...r})=>r);
  const expected=values(variant==='neither'?load('D'):saved);
  if (variant==='early') {
    // The corrective write must precede both clicks.
    [expected[4],expected[5]]=[expected[5],expected[4]];
    expected[5].label=2;
  } else if (variant==='detached') {
    for (const row of expected.slice(1)) row.attached=false;
    expected.find(r=>r.event==='accepted').label=1;
  } else if (variant==='duplicate') {
    expected.splice(4,0,{...expected[3]});
  } else if (variant==='interleaved') {
    expected.splice(4,0,{...expected[5]},{...expected[3]});
  }
  if (!isDeepStrictEqual(values(rows),expected)) throw Error('Different event order or outcome. Investigate before use.');
  console.error('Chromium '+browser.version());
  console.log(JSON.stringify(rows,null,2));
} finally {
  await browser.close();
}
