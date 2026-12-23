# Agent Registry Governance & Attribution Tiers

This document defines how AI coding agents and automation bots are registered, verified, and deprecated in `packages/engine/src/registry/agent-registry.ts`.

## Attribution Tiers

`matchAgentAttribution()` separates every match into an explicit confidence tier so weak branch-name guesses are never presented with the same certainty as verified bot accounts:

| Tier | Signal Source | Confidence Multiplier | Example |
| :--- | :--- | :--- | :--- |
| **`verified`** | Official `botUsernames` login or GitHub `appIds` | `1.00x` | `copilot-swe-agent[bot]`, App ID `1143301` |
| **`probable`** | `Co-Authored-By` or commit trailer signatures | `0.85x` | `Co-Authored-By: Claude` |
| **`pattern-match`** | Branch naming prefix conventions | `0.65x` | `cursor/fix-auth` |

## Required Registry Fields

Every `AgentRegistryEntry` in `AGENT_REGISTRY` must include:
- `id`: Stable lowercase kebab-case identifier (e.g. `claude-code`, `github-copilot`).
- `name` & `vendor`: Human-readable agent name and maintainer organization.
- `botUsernames` & `appIds`: Verified GitHub logins and App IDs.
- `branchPrefixes` & `commitTrailers`: Deterministic matching patterns.
- `verificationStatus`: `verified | provisional | deprecated`.
- `confidence`: Base confidence (`0-1`).
- `lastVerifiedAt`: ISO date (`YYYY-MM-DD`) of last maintainer verification.

## Adding or Deprecating an Agent

1. Open an issue or PR targeting `packages/engine/src/registry/agent-registry.ts`.
2. Include verifiable public evidence (official GitHub App ID, documented commit trailer format, or bot login).
3. Add unit tests in `packages/engine/src/phase2_6.test.ts` covering the expected attribution tier.
4. Deprecated entries must set `verificationStatus: 'deprecated'` so `matchAgentAttribution()` excludes them while preserving audit history.
