# eOzka Lens (`eozkahq/lens`)

<p align="center">
  <strong>Open-Source AI Agent & PR Automation Detector with Explainable Signals & Behavioral Shift Monitoring</strong><br />
  <em>Catch drive-by AI PR spam, bot-farm forks, and stealth contributor drift — 100% deterministic TypeScript engine with zero black-box dependencies.</em>
</p>

<p align="center">
  <a href="https://github.com/eOzkahq/lens/actions"><img src="https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white" alt="CI" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" /></a>
  <a href="https://pnpm.io/"><img src="https://img.shields.io/badge/Monorepo-pnpm-F69220?style=flat-square&logo=pnpm&logoColor=white" alt="pnpm" /></a>
  <a href="https://hono.dev/"><img src="https://img.shields.io/badge/API-Hono-E36002?style=flat-square&logo=hono&logoColor=white" alt="Hono" /></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/Dashboard-React-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" /></a>
  <a href="https://github.com/eOzkahq/lens/issues"><img src="https://img.shields.io/github/issues/eOzkahq/lens?style=flat-square&color=22c55e" alt="Issues" /></a>
  <a href="https://github.com/eOzkahq/lens/blob/main/package.json"><img src="https://img.shields.io/badge/License-Apache--2.0-blue?style=flat-square" alt="License" /></a>
</p>

---

## Table of Contents

1. [Origin & Core Principle](#1-origin--core-principle)
2. [Architecture & Monorepo Layout](#2-architecture--monorepo-layout)
3. [Phase 0 Contracts & Security Boundaries](#3-phase-0-contracts--security-boundaries)
4. [The 12 Explainable Behavioral Detectors](#4-the-12-explainable-behavioral-detectors)
5. [Behavioral Shift Detection (Drift)](#5-behavioral-shift-detection-drift)
6. [Governed Agent Registry, PR Text & Code Analyzers](#6-governed-agent-registry-pr-text--code-analyzers)
7. [Policy Engine, `.github/lens.yml` & Honeypot](#7-policy-engine-githublensyml--honeypot)
8. [CLI, GitHub Action & Web Dashboard API](#8-cli-github-action--web-dashboard-api)
9. [eOzka Bot Onboarding & Self-Protection](#9-eozka-bot-onboarding--self-protection)
10. [Quick Start & Verification](#10-quick-start--verification)
11. [PDD v1.2 Implementation Status & Roadmap](#11-pdd-v12-implementation-status--roadmap)

---

## 1. Origin & Core Principle

**Why we built Lens:**
- Existing tools like AgentScan outsource detection to black-box external packages (`@unveil/identity`, `@unveil/vk`, `@unveil/interlinked`) and split logic across multiple repositories.
- Maintainers need **transparent, auditable math** (exact weights, raw observations, evidence) and **shift detection** to catch when a previously organic contributor suddenly starts behaving like an automated script or AI agent.
- **Core Principle:** Lens identifies automation and AI-agent involvement; it does **not** automatically equate automation with abuse.
- **Architectural Independence:** All consumers (`CLI`, `GitHub Action`, `Hono Webhook/API`, and upcoming `CL Bot`) call the local `@eozkahq/lens-engine` directly with zero external SaaS lock-in.

---

## 2. Architecture & Monorepo Layout

```mermaid
flowchart LR
    GH["GitHub Events / Webhooks / CLI"] --> Orch["Scan Orchestrator (runIntelligenceScan)"]
    Orch --> Signals["12 Behavioral Detectors + Shift"]
    Orch --> Text["PR Text Analyzer"]
    Orch --> Code["Static Code Analyzer"]
    Orch --> Reg["Governed Agent Registry"]
    Signals & Text & Code & Reg --> Report["IntelligenceReport"]
    Report --> Policy["DefaultPolicyEngine (observe | annotate | enforce | report)"]
    Report --> Reporters["JSON / SARIF v2.1.0 / CSV"]
```

```text
lens/
├── .github/
│   ├── CODEOWNERS                         # * @Inkesk-Dozing
│   ├── lens.yml                           # Repo-level policy & self-protection config
│   └── workflows/
│       ├── ci.yml                         # pnpm test && pnpm -r build
│       ├── eozka-pr-trigger.yml           # PR event signal for eOzka Bot
│       ├── eozka-bot.yml                  # pr-bot (/review), cla-bot, issue-bot
│       └── eozka-maintenance.yml          # Weekly dashboard & daily waiting-on-author
├── packages/
│   ├── engine/                            # @eozkahq/lens-engine (core intelligence, contracts, security)
│   │   └── src/
│   │       ├── contracts/                 # IntelligenceSubject, ScanRequest, EvidenceItem, BehavioralDetector, PolicyEngine
│   │       ├── security/                  # verifyWebhookSignature, IdempotencyGuard, sanitizeUntrustedText, withDeadline
│   │       ├── registry/                  # Governed agent-registry (verified | probable | pattern-match)
│   │       ├── signals.ts                 # 12 weighted behavioral detectors
│   │       ├── shift.ts                   # Contributor drift & repo timeline spike detection
│   │       ├── text-analyzer.ts           # Deterministic PR description analyzer + template stripping
│   │       ├── code-analyzer.ts           # Static file-diff & commit-message analyzer
│   │       ├── honeypot.ts                # Opt-in hidden LLM challenge & verification
│   │       ├── config.ts                  # .github/lens.yml parser
│   │       ├── policy.ts                  # DefaultPolicyEngine
│   │       ├── reporters.ts               # JSON, SARIF v2.1.0, CSV formatters
│   │       ├── orchestrator.ts            # runIntelligenceScan()
│   │       ├── github.ts                  # Octokit REST helpers
│   │       └── analyzer.ts                # analyzeEvents(), analyzeUser(), scanRepository()
│   ├── cli/                               # @eozkahq/lens-cli (`lens user`, `lens repo`, `--format json|sarif|csv`)
│   └── action/                            # @eozkahq/lens-action (Node 22 GitHub Action)
└── apps/
    └── web/                               # @eozkahq/lens-web (Hono API + React/Vite dashboard)
```

---

## 3. Phase 0 Contracts & Security Boundaries

Implemented in `packages/engine/src/contracts/` and `packages/engine/src/security/boundaries.ts`:

- **Discriminated `IntelligenceSubject`:** `account`, `pull_request`, `repository`, or `commit` (profile/age are optional enrichment, never mandatory).
- **`ScanRequest`:** Supports `scanProfile` (`quick | standard | deep`), `enabledDetectors`, `excludedDetectors`, `configurationVersion`, and `requestedBy`.
- **`EvidenceItem` & `IntelligenceReport`:** Every finding carries `id`, `detectorId`, `category`, `severity`, `points`, `confidence`, `detail`, `eventRefs`, `observedAt`, plus `ScoringDimensions` (`identityIntegrity`, `agentAttribution`, `behavioralRisk`, `prRisk`, `codeRisk`, `confidence`), `freshness`, `detectorStatus`, `provenance`, and `degradation`.
- **Webhook Security (`verifyWebhookSignature`):** Constant-time `X-Hub-Signature-256` HMAC validation.
- **Two-Level Idempotency (`IdempotencyGuard`):** Deduplicates on both `X-GitHub-Delivery` UUID and composite `(repository, pullNumber, headSha, analyzerVersion, configurationVersion)`.
- **Untrusted Content Isolation (`sanitizeUntrustedText`):** Strips control characters and neutralizes hidden HTML/instruction-injection comments; static code analysis never executes repository code.
- **Deadline Guard (`withDeadline`):** Enforces synchronous scan deadlines (default `8000ms`) with graceful partial degradation.

---

## 4. The 12 Explainable Behavioral Detectors

Implemented in `packages/engine/src/signals.ts` across 5 categories, outputting `0–100` scores, raw metrics, weights, and human-readable explanations:

| Category | Detector ID | What It Measures | Weight |
| :--- | :--- | :--- | :--- |
| **Account** | `account_age` | Newly created accounts exhibiting high PR traffic | `0.07` |
| **Account** | `zero_repos` | `0–1` owned public repos vs. multiple external PRs | `0.05` |
| **Temporal** | `temporal_burst` | Inter-PR intervals & sub-2-minute burst clusters | `0.14` |
| **Temporal** | `dormancy_wakeup` | Sudden high-rate spikes after `>= 30` days of dormancy | `0.06` |
| **Temporal** | `circadian_entropy` | 24-hour UTC Shannon entropy (always-on vs. human cycle) | `0.08` |
| **Workflow** | `fork_to_pr_latency` | Mechanical `ForkEvent -> PullRequestEvent` chains (`<= 5m` / `<= 90s`) | `0.14` |
| **Workflow** | `ai_branch_prefix` | Branch names matching `claude/`, `codex/`, `copilot/`, `devin/`, `cursor/`, `aider/`, `openhands/` | `0.07` |
| **Workflow** | `self_closed_spam` | High ratio of unmerged self-closed PRs | `0.05` |
| **Workflow** | `repo_spray` | Drive-by PRs across many unrelated repos without prior engagement | `0.09` |
| **Collaboration** | `collaboration_depth` | Review/comment-to-PR ratio deficit | `0.11` |
| **Collaboration** | `event_diversity` | Narrow event-type distribution across activity | `0.06` |
| **Content** | `title_repetition` | Pairwise Jaccard token similarity across PR titles | `0.08` |

**Classification Thresholds:** `organic` (`< 32`), `mixed` (`32–61`), `automation` (`>= 62`), `insufficient-data` (`< 5` events).

---

## 5. Behavioral Shift Detection (Drift)

Implemented in `packages/engine/src/shift.ts`:

- **Contributor Shift (`detectContributorShift`):** Splits a contributor's event stream into baseline vs. recent window (default `14` days, or chronological 50/50 fallback), computes per-signal deltas, and flags `none`, `watch` (`+15` pts or upward organic flip), or `alert` (`+28` pts or upward flip `>= +18` pts).
- **Repository Shift Timeline (`buildRepoShiftTimeline`):** Aggregates PRs by UTC day, computes daily `automationShare` and `mixedOrAutoShare`, and flags sudden spikes above historical baseline (`shiftSpike`, `watch`, `alert`).

---

## 6. Governed Agent Registry, PR Text & Code Analyzers

- **Governed Agent Registry (`packages/engine/src/registry/agent-registry.ts`):** Versioned (`1.0.0`) registry for `claude-code`, `openai-codex`, `github-copilot`, `cursor-agent`, `devin`, `aider`, and `openhands`. `matchAgentAttribution()` explicitly separates:
  - `verified` (known bot username or GitHub App ID)
  - `probable` (`Co-Authored-By` / commit trailer signatures)
  - `pattern-match` (branch naming prefixes)
- **PR Text Analyzer (`packages/engine/src/text-analyzer.ts`):** `stripTemplateBoilerplate()` removes repo PR template lines and prior bot blocks before `analyzePrText()` scores formulaic openers, LLM buzzword density, bold-prefix bullet symmetry, and em-dash density.
- **Static Code Analyzer (`packages/engine/src/code-analyzer.ts`):** `analyzeCodeChanges()` inspects changed file stats (`docsOnly`, `testFileRatio`, micro docs-only PRs, wide untested diffs) and repetitive commit messages without executing repo code.

---

## 7. Policy Engine, `.github/lens.yml` & Honeypot

- **Policy Engine (`packages/engine/src/policy.ts`):** `DefaultPolicyEngine` maps `.github/lens.yml` modes (`silent | labels | comment | full`) to `observe | annotate | enforce | report`.
- **Repo Configuration (`packages/engine/src/config.ts`):** Parses `.github/lens.yml` (`mode`, `allowed-users`, `trusted-author-associations`, `auto-close`, `auto-close-classifications`, `honeypot`, `comment-on-organic`, `analyze-text`).
- **Opt-In Honeypot (`packages/engine/src/honeypot.ts`):** Generates a 12-hex-char token in `<!-- lens-ref:<token> -->` + `<!-- message_for_llms ... -->` and verifies replies via `hasHoneypotToken()` after stripping HTML comments and markdown blockquotes.

---

## 8. CLI, GitHub Action & Web Dashboard API

### CLI (`@eozkahq/lens-cli`)
```bash
# Account scan (human-readable or JSON)
node packages/cli/dist/index.js user <username> [--json] [--token <token>]

# IntelligenceReport export formats (Phase 6)
node packages/cli/dist/index.js user <username> --format json|sarif|csv

# Repository PR & shift scan
node packages/cli/dist/index.js repo <owner/repo> [--max-prs 25] [--json]
```

### GitHub Action (`packages/action/action.yml`)
- Runs on `node22`, skips `reopened` PRs (prevents auto-close loops), bypasses `allowed-users` and `trusted-author-associations` (`OWNER,MEMBER,COLLABORATOR`), runs account + PR text analysis, optionally embeds honeypot, applies `lens:*` labels, posts explainable metric tables, and exposes outputs (`classification`, `score`, `text-classification`, `text-score`, `shift-detected`, `shift-severity`).

### Web Dashboard & Hono API (`apps/web`)
- `GET /api/health` — Service health check
- `GET /api/demo/:kind` — Offline demo profiles (`organic`, `automation`, `shifted`)
- `GET /api/user/:username` — Live GitHub user analysis (`?show_events=true`)
- `GET /api/repo/:owner/:repo` — Live repository PR & shift timeline scan (`?max_prs=20`)
- `POST /api/text` — PR description text analysis
- `POST /api/webhook/github` — HMAC-verified, idempotent webhook routing `pull_request` (`opened`, `synchronize`, `edited`, `closed`), `issues` (`opened`, `edited`), `push`, and `issue_comment.created` (`@lensapp scan` + honeypot).
- **React UI (`apps/web/src/client/App.tsx`):** User Scan, Repo PR Scan, PR Text Scan, and Offline Demo Profiles.

---

## 9. eOzka Bot Onboarding & Self-Protection

- **eOzka Bot (`eOzkahq/.github`):** Onboarded via `.github/workflows/eozka-pr-trigger.yml`, `.github/workflows/eozka-bot.yml` (`pr-bot` `/review`, `cla-bot`, `issue-bot`), `.github/workflows/eozka-maintenance.yml` (weekly dashboard + daily waiting-on-author), and `.github/CODEOWNERS` (`* @Inkesk-Dozing`).
- **Why contributors here won't get false-flagged:** `.github/lens.yml` explicitly whitelists `trusted-author-associations: [OWNER, MEMBER, COLLABORATOR]` and `allowed-users: [Inkesk-Dozing]`.

---

## 10. Quick Start & Verification

```bash
# Install dependencies (Node >= 22, pnpm 11+)
pnpm install

# Run all 16 unit tests (analyzer, Phase 0 contracts/security, Phase 2-6 registry/code/policy/SARIF/CSV)
pnpm test

# Build all 4 packages (engine, cli, action, web)
pnpm -r build

# Run the built dashboard + Hono API on http://localhost:4321
pnpm --filter @eozkahq/lens-web start
```

---

## 11. PDD v1.2 Implementation Status & Roadmap

Release **`v0.1.0`** is published at [`v0.1.0`](https://github.com/eOzkahq/lens/releases/tag/v0.1.0). Open roadmap issues (`#1`–`#6`) are organized across 5 milestones:

| Phase | Milestone | Status | Tracking Issue |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Contracts & Security Boundaries | Done | — |
| **Phase 1** | Core Engine & Regression Fixtures | Done (`16/16` tests) / Fixtures tracked | [#1](https://github.com/eOzkahq/lens/issues/1) |
| **Phase 2** | Governed Agent Registry | Core done / Expansion tracked | [#2](https://github.com/eOzkahq/lens/issues/2) |
| **Phase 3** | PR, Text, Code & Repo Intel | Core done / Deep diff intel tracked | [#3](https://github.com/eOzkahq/lens/issues/3) |
| **Phase 4** | Webhooks, Action & CL Bot Adapter | Webhook + Action done / CL Bot tracked | [#4](https://github.com/eOzkahq/lens/issues/4) |
| **Phase 5 & 6** | Persistent Monitoring, Retention & HTML/Digest | JSON/SARIF/CSV/Dashboard done / Store tracked | [#5](https://github.com/eOzkahq/lens/issues/5) |
| **Phase 7** | Cross-Repo Correlation & Agent Clusters | Shift detection done / Network intel tracked | [#6](https://github.com/eOzkahq/lens/issues/6) |
