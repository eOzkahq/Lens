# Contributing to eOzka Lens

Thanks for helping. This page covers how to pick up work and what a pull request needs before it can be merged.

## Picking up an issue

- Comment on the issue first and wait to be assigned before you start.
- One assigned issue per person at a time.
- An assigned issue with no activity for 2 weeks may be reassigned.

## Before you start

- Search open issues and pull requests first; someone may already be working on it.
- If two pull requests fix the same thing, the earlier one gets priority.
- Open an issue to discuss first before changing scoring weights, classification thresholds, or core dependencies.

## Getting the code

1. Fork the repository on GitHub, then clone your fork:

   ```bash
   git clone https://github.com/<your-username>/Lens.git
   cd Lens
   ```

2. Add the original repository as `upstream`:

   ```bash
   git remote add upstream https://github.com/eOzkahq/Lens.git
   ```

3. Create a branch from an up-to-date `main`:

   ```bash
   git checkout main
   git pull upstream main
   git checkout -b <your-branch-name>
   ```

4. Install dependencies using Node >= 22 and pnpm 11+:

   ```bash
   pnpm install
   ```

## Setup and checks

Run the same checks that CI runs:

```bash
pnpm test       # full Vitest suite (packages/engine)
pnpm typecheck  # TypeScript check across all workspace packages
pnpm -r build   # production build (engine, cli, action, web)
```

All tests and builds must pass before a pull request can be merged.

## Pull requests

- Keep each pull request small and focused: one issue per pull request.
- Bug fixes and new detectors need unit or regression tests that fail without the change.
- Use a conventional title, e.g. `feat(detectors): add push_burst temporal detector`, `docs: ...`, or `test(regression): ...`.
- Put `Closes #N` in the description so the issue closes when the pull request is merged.
- Follow the PR template (`How It Works`, `Files Changed`, `Verification` with actual commands run).
- Recommended (not mandatory): sign off commits with DCO (`git commit -s`).

## CI, eOzka Bot, and review

- CI for first-time contributors requires maintainer approval before running.
- `eOzka Bot` runs PR triage, CLA checks, and `/review` feedback on pull requests.
- When a maintainer is waiting for you to reply or push, the `waiting-on-author` workflow tracks inactivity and posts follow-up reminders. Replying or pushing stops the clock.

## Security and test fixtures

- Never commit real GitHub tokens, emails, or un-anonymized contributor PII in `tests/fixtures/`.
- Do not open public issues for security vulnerabilities. Report them privately via GitHub Security Advisories (`https://github.com/eOzkahq/Lens/security/advisories/new`).
