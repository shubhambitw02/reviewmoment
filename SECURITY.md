# Privacy and security

Use synthetic samples. The standalone action checker has no network or storage calls. The CLI reports fixture values to stdout. The optional agent sends synthetic observations to a local Ollama server. The control selector sends your typed question to that server. Do not enter secrets or customer data.

The SDK tests use a memory transport. The placeholder DSNs in tests and the memory adapter are dummy values. Never commit real DSNs, tokens, local environment files or trace exports.

Only use `--sentry` with permission to send data to your own dedicated Sentry SaaS project. It requires `SENTRY_DSN`, an independently verified numeric `APPROVED_PROJECT_ID` and `ALLOW_SENTRY_EXPORT=synthetic` in the process environment. Check the in-memory output first. External telemetry can include IDs, run digests, model name, tool names, timestamps, durations, usage counts and failure status. Even failed investigations can produce traces.

For sensitive reports, use the repository's private vulnerability reporting option if available. Otherwise open a public issue asking for a private contact channel without disclosing the details.
