# Contributing

A useful report includes a small synthetic example, the value on screen, the value the handler read, the expected value and whether the final state recovered. Include Node and browser versions when relevant. Leave out real customer data, credentials, private recordings and telemetry.

Run `node --test` and `node examples/checkout.mjs` before opening a pull request. For tracing changes also run `npm ci --ignore-scripts` and `npm run test:sdk`. Keep the standalone helper dependency-free. Include a failing example and a matching control for a new comparison. Link any third-party materials and document their licenses.

Good first contributions include a localized price example with integer minor units, a checkbox example or an accessible dropdown test that compares its selected option with the submitted value. Describe how you verified it.

For a security concern, follow [SECURITY.md](SECURITY.md).
