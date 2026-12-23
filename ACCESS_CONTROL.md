# Access Control, Token Scopes & Content Isolation

This matrix defines the minimum required permissions, webhook authentication rules, and untrusted-content boundaries across all `eOzkahq/Lens` integration surfaces.

## Minimum GitHub Permissions

| Surface | Required Permissions | Notes |
| :--- | :--- | :--- |
| **CLI (`@eozkahq/lens-cli`)** | Public read (`GITHUB_TOKEN` optional) | Only reads public user events, profiles, and repo PR metadata. |
| **GitHub Action (`@eozkahq/lens-action`)** | `contents: read`, `pull-requests: write`, `issues: write` | Never requires org admin or repo write access. |
| **Webhook / GitHub App (`apps/web`)** | `pull_requests: read/write`, `issues: read/write`, `metadata: read` | Restricted to subscribed events (`pull_request`, `issues`, `issue_comment`, `push`). |
| **CL Bot (`apps/clbot-integration`)** | Local engine consumer | Consumes `@eozkahq/lens-engine` directly; inherits repo `.github/lens.yml` rules. |

## Webhook & Command Guards

1. **Constant-Time Signature Verification (`verifyWebhookSignature`):**
   - Validates `X-Hub-Signature-256` against `GITHUB_WEBHOOK_SECRET` using `crypto.timingSafeEqual`.
2. **Two-Level Idempotency (`IdempotencyGuard`):**
   - Level 1: Deduplicates `X-GitHub-Delivery` UUIDs.
   - Level 2: Deduplicates semantic scan keys (`repository:pullNumber:headSha:analyzerVersion:configurationVersion`).
3. **Manual Command Authorization:**
   - `@lensapp scan` triggers are restricted to `OWNER`, `MEMBER`, and `COLLABORATOR` associations.
   - Reopened PRs are never re-scanned to prevent auto-close loops.

## Untrusted Content Isolation

- **Prompt-Injection Neutralization (`sanitizeUntrustedText`):** Strips ASCII control characters (`0x00-0x1F`, `0x7F`) and removes hidden HTML comments (`<!-- ... -->`) before analyzing PR or issue text.
- **Zero Code Execution:** Static `code-analyzer` and `text-analyzer` only inspect GitHub API metadata and diffs; repository code is never executed.
- **Synchronous Deadline (`withDeadline`):** Enforces an `8000ms` synchronous scan budget with graceful partial degradation (`DegradationReport`).
