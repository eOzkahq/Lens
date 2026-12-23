# Testing & Detection Replay Plan

This guide covers unit testing, obfuscated fixture rules, and the Detection Replay regression suite for `eOzkahq/Lens`.

## Running Tests Locally

```bash
pnpm test       # Run all Vitest suites in packages/engine
pnpm typecheck  # Type-check all workspace packages
pnpm -r build   # Build engine, cli, action, and web
```

## Unit Test Standards

- **Detectors (`packages/engine/src/signals.ts`):** Every new detector must include positive tests (synthetic automated/bot stream) and negative tests (normal organic human workflow) in `packages/engine/src/analyzer.test.ts`.
- **Security Boundaries (`packages/engine/src/security/boundaries.ts`):** Test constant-time HMAC validation, two-level `IdempotencyGuard` deduplication, `sanitizeUntrustedText()`, and `withDeadline()` timeouts.
- **Registry, Policy & Reporters:** Validate schema rules, `DefaultPolicyEngine` decisions, and `JSON` / `SARIF` / `CSV` outputs.

## Obfuscated Fixtures (`tests/fixtures/`)

Before committing any real-world GitHub event stream as a regression fixture:
1. Run `scripts/obfuscate-fixture.ts` to deterministically hash usernames and repository slugs while preserving event types, timestamps, and relative intervals.
2. Strip any email addresses, GitHub tokens, or private URLs.
3. Verify the scrubbed JSON conforms to `GitHubEventRecord[]`.

## Detection Replay (`tests/regression/`)

- The replay runner executes `runIntelligenceScan()` against every fixture under `tests/fixtures/` and asserts expected classification (`organic`, `mixed`, `automation`, `insufficient-data`), score bounds, and shift severity.
- **Target Runtime:** Under `2s` in CI (`.github/workflows/ci.yml`) with zero live network calls.
