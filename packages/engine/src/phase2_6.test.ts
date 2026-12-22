import { describe, expect, it } from 'vitest'
import {
  DefaultPolicyEngine,
  analyzeCodeChanges,
  formatReportAsCsv,
  formatReportAsSarif,
  matchAgentAttribution,
  runIntelligenceScan,
} from './index.js'

describe('Phase 2-6: Registry, Code Analyzer, Policy & Reporters', () => {
  it('attributes known AI agents with explicit verification tiers', () => {
    const verified = matchAgentAttribution({ username: 'copilot-swe-agent[bot]' })
    expect(verified[0]?.agentId).toBe('github-copilot')
    expect(verified[0]?.tier).toBe('verified')

    const probable = matchAgentAttribution({
      commitMessages: ['feat: add cache\n\nCo-Authored-By: Claude <noreply@anthropic.com>'],
    })
    expect(probable[0]?.agentId).toBe('claude-code')
    expect(probable[0]?.tier).toBe('probable')

    const pattern = matchAgentAttribution({ branches: ['cursor/fix-auth'] })
    expect(pattern[0]?.agentId).toBe('cursor-agent')
    expect(pattern[0]?.tier).toBe('pattern-match')
  })

  it('flags micro docs-only PRs and wide untested diffs in code-analyzer', () => {
    const micro = analyzeCodeChanges({
      files: [{ filename: 'README.md', additions: 2, deletions: 1 }],
    })
    expect(micro.docsOnly).toBe(true)
    expect(micro.codeRisk).toBeGreaterThanOrEqual(35)

    const wide = analyzeCodeChanges({
      files: Array.from({ length: 26 }, (_, i) => ({
        filename: `src/mod-${i}.ts`,
        additions: 15,
        deletions: 2,
      })),
      commitMessages: ['update', 'update', 'update', 'update'],
    })
    expect(wide.testFileRatio).toBe(0)
    expect(wide.codeRisk).toBeGreaterThanOrEqual(60)
  })

  it('evaluates PolicyEngine and exports SARIF v2.1.0 + CSV', async () => {
    const base = Date.parse('2026-12-01T00:00:00Z')
    const events = Array.from({ length: 6 }, (_, i) => [
      {
        id: `f-${i}`,
        type: 'ForkEvent',
        createdAt: new Date(base + i * 30_000).toISOString(),
        repo: `org/repo-${i}`,
      },
      {
        id: `p-${i}`,
        type: 'PullRequestEvent',
        action: 'opened',
        createdAt: new Date(base + i * 30_000 + 10_000).toISOString(),
        repo: `org/repo-${i}`,
        prTitle: `Fix typo in module ${i}`,
      },
    ]).flat()

    const report = await runIntelligenceScan(
      {
        subject: { type: 'account', username: 'bot-user', userId: 10 },
        scanProfile: 'standard',
        configurationVersion: '1',
        requestedBy: 'test',
      },
      {
        events,
        files: [{ filename: 'README.md', additions: 1, deletions: 1 }],
      },
    )

    const policy = new DefaultPolicyEngine().evaluate(report)
    expect(policy.labelsToAdd).toContain('lens:automation')
    expect(policy.shouldComment).toBe(true)

    const sarif = JSON.parse(formatReportAsSarif(report))
    expect(sarif.version).toBe('2.1.0')
    expect(sarif.runs[0].tool.driver.name).toBe('eozkahq/lens')

    const csv = formatReportAsCsv(report)
    expect(csv.split('\n')[0]).toContain('reportId,classification,detectorId')
  })
})
