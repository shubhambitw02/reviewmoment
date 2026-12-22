# ReviewMoment

Catch a UI bug that disappears before the test ends. ReviewMoment checks whether the value on screen at the moment of an action agrees with the value the app handles.

In the sample React cart, a delayed translation changes the label after the app has accepted two items. The label corrects itself before the final check.

| When | Displayed | App value | What a test sees |
| --- | ---: | ---: | --- |
| First Review at 1,013 ms | 1 | 2 | Mismatch |
| Second Review at 1,761 ms | 2 | 2 | Match |
| Final check at 2,149 ms | 2 | 2 | Match |

## Run the example

Use Node.js 22.22+ or 24. From the repository root, run these commands with no package installation, model, credentials or network access.

```sh
node examples/checkout.mjs
node cli.mjs report A
node --test
```

The example prints `matches: false` for the first click, then `matches: true`. The report lists the sequence of changes and a suggested experiment. Run `node control.mjs skip_write` to compare against a case where the stale translation never ran.

## Check your own UI

Copy [reviewmoment.mjs](reviewmoment.mjs) and the [MIT license](LICENSE) into your project. This standalone ES module has no dependencies. Call it in a test handler before awaiting a request or updating the UI. For a numeric label containing just the quantity, a test can use this pattern.

```js
import { assertAction } from './reviewmoment.mjs';

function onReview(quantityToSubmit) {
  const text = document.querySelector('[data-testid="quantity"]').textContent.trim();
  if (!/^\d+$/.test(text)) throw new Error('Expected a numeric quantity');
  assertAction({
    displayed: Number(text),
    handled: quantityToSubmit,
    expected: 2
  });
}
```

- `assertAction` throws on disagreement or failure to meet the optional expectation. Use it in tests because a thrown error can interrupt a real checkout.
- `checkAction` returns `{ matches }` and, when an expectation is supplied, `displayedAsExpected` and `handledAsExpected`. It returns no sampled values.
- Normalize units and localized labels first. All inputs must share a type and be strings, booleans or finite numbers. Comparisons are exact. For currency, use integer minor units.
- The caller supplies the samples. A DOM read cannot establish what the user perceived. A matching pair can still be wrong if both values are stale. Supply an independent expectation when possible.

The reusable module compares values. The remaining CLI and agent experiments are specific to a two-item cart with a simulated translation. They do not instrument arbitrary apps.

## Explore the cart

```sh
node cli.mjs check
node cli.mjs inspect A inspect_reviews
node cli.mjs inspect A inspect_changes
node control.mjs skip_repair
node cli.mjs report recording duplicate
```

| Capture | Change | First Review | Final state |
| --- | --- | --- | --- |
| A | Stale write, then correction | Mismatch | Match |
| B | Both writes use current data | Match | Match |
| C | Stale write with no correction | Mismatch | Mismatch |
| D | Stale write omitted | Match | Match |

A–D are recorded samples from a synthetic React fixture with scripted clicks. The six named variants in `evidence.mjs` are derived test cases. Timings can vary across machines. A late write is a possible explanation within this fixture. The experiment makes no claim about any real translation service or production error rate.

## Optional experiments

**Browser.** Install the pinned React, esbuild and Playwright packages, then a compatible Chromium in an environment that supports its sandbox.

```sh
npm ci --prefix browser --ignore-scripts --no-audit --no-fund
cd browser
npx playwright install chromium
cd ..
node browser/capture.mjs A
node browser/capture.mjs A early
```

The runner uses an offline page and compares event order and outcomes, ignoring exact timestamps. A trusted compatible Chromium executable can also be selected with `REVIEW_CHROMIUM`. The fixture uses real timers and can fail on a heavily loaded host.

**Local model.** With Ollama already running locally and a supported model installed, run `node cli.mjs agent A`. The default is `qwen3:4b`. The other supported value of `REVIEW_MODEL` is `qwen3.5:9b-q4_K_M`. The agent requests recorded evidence, checks a proposed diagnosis and suggests a follow-up. It can fail or abstain. No model is bundled or automatically downloaded. The client talks to loopback. Configure Ollama itself for local-only use. Keep inputs synthetic.

**Tracing.** Use the following to test the Sentry SDK in memory with scripted replies. The final command also uses the local model.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run test:sdk
node cli.mjs agent A --trace
```

The separate `--sentry` flag enables external delivery of synthetic telemetry only with an explicitly configured DSN, project ID and opt-in. See [SECURITY.md](SECURITY.md). Local checks do not require a Sentry account.

## Background and contributions

[Original DEV write-up](https://dev.to/shubhambitw02/two-tool-calls-took-08-ms-my-ai-agent-spent-896-seconds-between-them-3pa5) · [Video walkthrough](https://youtu.be/kKDlF_l7qco) · [Contributing](CONTRIBUTING.md)

This version builds on the Sentry challenge project and adds a standalone assertion helper. Historical agent measurements apply to the versions described in the write-up. The private trace archive is excluded. AI tools assisted with implementation, documentation and tests.

Maintained by Shubham Pandey ([@shubhambitw02](https://github.com/shubhambitw02)). Released under the [MIT license](LICENSE). Dependencies retain their own licenses.
