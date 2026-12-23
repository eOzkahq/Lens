# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `0.1.x` | Yes |
| `< 0.1.0` | No |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Report vulnerabilities privately through GitHub Security Advisories:
- https://github.com/eOzkahq/Lens/security/advisories/new

### Response Targets
- **Acknowledgement:** Within 48 hours of report submission.
- **Triage & Assessment:** Within 5 business days.
- **Coordinated Fix & Advisory:** Patched and released before public disclosure.

## Security Boundaries & In-Scope Threats

`eOzkahq/Lens` processes untrusted GitHub payloads, PR descriptions, and webhook events. The following threat classes are explicitly in scope:
1. **Webhook Forgery & Replay:** Bypassing `X-Hub-Signature-256` HMAC validation (`verifyWebhookSignature`) or two-level `IdempotencyGuard` deduplication in `packages/engine/src/security/boundaries.ts`.
2. **Prompt / Instruction Injection:** Untrusted PR or issue body text bypassing `sanitizeUntrustedText()` or spoofing honeypot challenge verification.
3. **Static Analysis Isolation:** Any path where static code/text analysis executes repository code or leaks local filesystem/environment secrets.
4. **ReDoS:** Catastrophic backtracking in regex-based text, branch-prefix, or commit-trailer detectors.
