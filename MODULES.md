# Module Architecture & Package Boundaries

This document defines the strict dependency boundaries across `eOzkahq/Lens` so downstream consumers (`cli`, `action`, `web`, and `clbot-integration`) stay decoupled from the core intelligence engine.

## Workspace Layout

```text
lens/
├── packages/
│   ├── engine/   # @eozkahq/lens-engine (contracts, detectors, shift, registry, policy, security)
│   ├── cli/      # @eozkahq/lens-cli    (terminal scanner & SARIF/CSV/JSON export)
│   └── action/   # @eozkahq/lens-action (Node 22 GitHub Action)
└── apps/
    ├── web/      # @eozkahq/lens-web    (Hono API, webhook handler, React dashboard)
    └── clbot-integration/ # (planned) CL Bot downstream adapter
```

## Allowed Dependency Direction

```mermaid
flowchart TB
    CLI["packages/cli"] --> Engine["@eozkahq/lens-engine"]
    Action["packages/action"] --> Engine
    Web["apps/web"] --> Engine
    CLBot["apps/clbot-integration"] --> Engine
```

### Hard Rules
1. **`packages/engine` owns all domain contracts and scoring:**
   - `contracts/`: `IntelligenceSubject`, `ScanRequest`, `EvidenceItem`, `IntelligenceReport`, `BehavioralDetector`, `PolicyEngine`.
   - `security/`: `verifyWebhookSignature`, `IdempotencyGuard`, `sanitizeUntrustedText`, `withDeadline`.
   - `registry/`: `AGENT_REGISTRY` and `matchAgentAttribution`.
   - `signals.ts`, `shift.ts`, `text-analyzer.ts`, `code-analyzer.ts`, `honeypot.ts`, `config.ts`, `policy.ts`, `reporters.ts`, `orchestrator.ts`.
2. **`packages/engine` must never import from `apps/*` or `packages/cli` / `packages/action`.**
3. **Consumers must not re-implement scoring or policy logic:**
   - `cli`, `action`, `web`, and `clbot-integration` call `runIntelligenceScan()`, `analyzeUser()`, `scanRepository()`, or `DefaultPolicyEngine` directly.
4. **CL Bot is a consumer, not the owner:**
   - `apps/clbot-integration` subscribes to CL Bot events and delegates all scoring and policy evaluation to `@eozkahq/lens-engine`.
