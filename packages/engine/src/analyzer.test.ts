import { describe, expect, it } from 'vitest'
import {
  analyzeEvents,
  analyzePrText,
  buildRepoShiftTimeline,
  createHoneypotChallenge,
  extractHoneypotToken,
  hasHoneypotToken,
  parseLensConfig,
} from './index.js'
import type { GitHubEventRecord, RepoPullRequestScan } from './types.js'

function makeOrganicEvents(): GitHubEventRecord[] {
  const base = Date.parse('2026-11-01T10:00:00Z')
  const events: GitHubEventRecord[] = []

  const titles = [
    'Refactor auth middleware for session refresh',
    'Add pagination support to /api/users',
    'Fix race condition in websocket reconnect',
    'Upgrade vitest and fix flaky timer spec',
  ]

  for (let i = 0; i < 4; i++) {
    const dayOffset = i * 3 * 86_400_000
    events.push({
      id: `org-push-${i}`,
      type: 'PushEvent',
      createdAt: new Date(base + dayOffset).toISOString(),
      repo: 'eozkahq/kelvin',
    })
    events.push({
      id: `org-pr-${i}`,
      type: 'PullRequestEvent',
      action: 'opened',
      createdAt: new Date(base + dayOffset + 3_600_000).toISOString(),
      repo: 'eozkahq/kelvin',
      prTitle: titles[i],
    })
    events.push({
      id: `org-rev-${i}`,
      type: 'PullRequestReviewEvent',
      createdAt: new Date(base + dayOffset + 7_200_000).toISOString(),
      repo: 'eozkahq/kelvin',
    })
    events.push({
      id: `org-com-${i}`,
      type: 'IssueCommentEvent',
      createdAt: new Date(base + dayOffset + 9_000_000).toISOString(),
      repo: 'eozkahq/kelvin',
    })
  }

  return events
}

function makeAutomatedEvents(): GitHubEventRecord[] {
  const base = Date.parse('2026-12-01T00:00:00Z')
  const events: GitHubEventRecord[] = []

  for (let i = 0; i < 8; i++) {
    const t = base + i * 45_000 // 45s apart!
    const repo = `random-org/repo-${i}`
    events.push({
      id: `bot-fork-${i}`,
      type: 'ForkEvent',
      createdAt: new Date(t).toISOString(),
      repo,
    })
    events.push({
      id: `bot-pr-${i}`,
      type: 'PullRequestEvent',
      action: 'opened',
      createdAt: new Date(t + 20_000).toISOString(),
      repo,
      prTitle: `Fix documentation typo in README module ${i}`,
    })
  }

  return events
}

describe('@eozkahq/lens-engine', () => {
  it('classifies collaborative developer activity as organic', () => {
    const result = analyzeEvents('alice-dev', makeOrganicEvents())
    expect(result.classification).toBe('organic')
    expect(result.score).toBeLessThan(32)
    expect(result.shift.detected).toBe(false)
  })

  it('classifies rapid fork-to-PR multi-repo spray as automation', () => {
    const result = analyzeEvents('spray-bot', makeAutomatedEvents())
    expect(result.classification).toBe('automation')
    expect(result.score).toBeGreaterThanOrEqual(62)
    expect(result.evidenceSummary.length).toBeGreaterThan(0)
  })

  it('catches behavioral shift when an organic contributor turns automated', () => {
    const organicPart = makeOrganicEvents()
    const automatedPart = makeAutomatedEvents().map((e, idx) => ({
      ...e,
      id: `shifted-${idx}`,
      createdAt: new Date(
        Date.parse('2026-12-18T02:00:00Z') + idx * 25_000,
      ).toISOString(),
    }))

    const result = analyzeEvents('hijacked-dev', [...organicPart, ...automatedPart])
    expect(result.shift.detected).toBe(true)
    expect(result.shift.severity).toBe('alert')
    expect(result.shift.delta).toBeGreaterThanOrEqual(28)
    expect(result.shift.baselineClassification).toBe('organic')
    expect(result.shift.recentClassification).toBe('automation')
  })

  it('returns insufficient-data when fewer than 5 events exist', () => {
    const result = analyzeEvents('new-user', makeOrganicEvents().slice(0, 3))
    expect(result.classification).toBe('insufficient-data')
    expect(result.confidence).toBeLessThan(0.3)
  })

  it('detects repo-level automation share spikes in timeline', () => {
    const prs: RepoPullRequestScan[] = [
      {
        number: 1,
        title: 'Feat A',
        url: 'https://github.com/eozkahq/lens/pull/1',
        state: 'merged',
        createdAt: '2026-12-10T10:00:00Z',
        author: { login: 'dev1' },
        analysis: {
          score: 10,
          classification: 'organic',
          confidence: 0.9,
          topSignals: [],
          shiftDetected: false,
          shiftSeverity: 'none',
          shiftDelta: 0,
        },
      },
      {
        number: 2,
        title: 'Feat B',
        url: 'https://github.com/eozkahq/lens/pull/2',
        state: 'merged',
        createdAt: '2026-12-11T10:00:00Z',
        author: { login: 'dev2' },
        analysis: {
          score: 12,
          classification: 'organic',
          confidence: 0.9,
          topSignals: [],
          shiftDetected: false,
          shiftSeverity: 'none',
          shiftDelta: 0,
        },
      },
      {
        number: 3,
        title: 'Automated typo 1',
        url: 'https://github.com/eozkahq/lens/pull/3',
        state: 'open',
        createdAt: '2026-12-12T10:00:00Z',
        author: { login: 'bot1' },
        analysis: {
          score: 85,
          classification: 'automation',
          confidence: 0.85,
          topSignals: [],
          shiftDetected: false,
          shiftSeverity: 'none',
          shiftDelta: 0,
        },
      },
      {
        number: 4,
        title: 'Automated typo 2',
        url: 'https://github.com/eozkahq/lens/pull/4',
        state: 'open',
        createdAt: '2026-12-12T10:05:00Z',
        author: { login: 'bot2' },
        analysis: {
          score: 88,
          classification: 'automation',
          confidence: 0.85,
          topSignals: [],
          shiftDetected: false,
          shiftSeverity: 'none',
          shiftDelta: 0,
        },
      },
    ]

    const { timeline, shiftAlert } = buildRepoShiftTimeline(prs)
    expect(timeline).toHaveLength(3)
    expect(timeline[2].shiftSpike).toBe(true)
    expect(shiftAlert.detected).toBe(true)
    expect(shiftAlert.severity).toBe('alert')
  })

  it('detects AI-generated PR text while stripping template boilerplate', () => {
    const template = '## Summary\nDescribe your changes\n## Test Plan\n- [ ] Unit tests'
    const aiBody = [
      '## Summary',
      'This pull request implements a comprehensive and robust caching layer.',
      'Key changes include:',
      '- **Cache Layer**: Streamlined lookup with seamless fallback.',
      '- **Metrics**: Ensuring robust observability.',
      '- **Docs**: Updated documentation.',
      '- **Tests**: Added unit coverage.',
      '## Test Plan',
      '- [ ] Unit tests',
    ].join('\n')

    const res = analyzePrText(aiBody, { prTemplate: template })
    expect(res.classification).not.toBe('organic')
    expect(res.score).toBeGreaterThanOrEqual(30)
    expect(res.signals.length).toBeGreaterThan(0)
  })

  it('generates and verifies honeypot challenges while ignoring quoted comments', () => {
    const challenge = createHoneypotChallenge()
    const extracted = extractHoneypotToken(challenge.commentBlock)
    expect(extracted).toBe(challenge.token)

    expect(hasHoneypotToken(`> <!-- lens-ref:${challenge.token} -->\nLooks good!`, challenge.token)).toBe(false)
    expect(hasHoneypotToken(challenge.token, challenge.token)).toBe(true)
  })

  it('parses .github/lens.yml repo config', () => {
    const cfg = parseLensConfig(`
mode: labels
auto-close: true
honeypot: true
allowed-users:
  - dependabot[bot]
`)
    expect(cfg.mode).toBe('labels')
    expect(cfg.autoClose).toBe(true)
    expect(cfg.honeypot).toBe(true)
    expect(cfg.allowedUsers).toContain('dependabot[bot]')
  })

  it('flags WatchEvent star-farming bursts and rapid repository creation', () => {
    const base = Date.parse('2026-12-20T04:00:00Z')
    const events: GitHubEventRecord[] = [
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `w-${i}`,
        type: 'WatchEvent',
        createdAt: new Date(base + i * 5_000).toISOString(),
        repo: `target/repo-${i}`,
      })),
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `rc-${i}`,
        type: 'CreateEvent',
        refType: 'repository',
        createdAt: new Date(base + 100_000 + i * 20_000).toISOString(),
        repo: `farm/empty-${i}`,
      })),
    ]

    const res = analyzeEvents('star-farm-bot', events)
    const watchSig = res.signals.find((s) => s.id === 'watch_activity')
    const repoCreateSig = res.signals.find((s) => s.id === 'repository_creation')
    expect(watchSig?.score).toBeGreaterThanOrEqual(50)
    expect(repoCreateSig?.score).toBeGreaterThanOrEqual(50)
  })

  it('flags 14h+ continuous coding marathons with no rest gaps', () => {
    const base = Date.parse('2026-12-21T00:00:00Z')
    const events: GitHubEventRecord[] = Array.from({ length: 24 }, (_, i) => ({
      id: `m-${i}`,
      type: 'PushEvent',
      createdAt: new Date(base + i * 40 * 60_000).toISOString(),
      repo: 'eozkahq/lens',
    }))

    const res = analyzeEvents('marathon-bot', events)
    const marathonSig = res.signals.find((s) => s.id === 'coding_marathons')
    expect(marathonSig?.score).toBeGreaterThanOrEqual(65)
  })

  it('flags rapid multi-repo push bursts while ignoring small rebases', () => {
    const base = Date.parse('2026-12-22T06:00:00Z')
    const burstEvents: GitHubEventRecord[] = Array.from({ length: 6 }, (_, i) => ({
      id: `pb-${i}`,
      type: 'PushEvent',
      createdAt: new Date(base + i * 10_000).toISOString(),
      repo: `org/repo-${i % 3}`,
    }))
    const burstRes = analyzeEvents('push-bot', burstEvents)
    const pushSig = burstRes.signals.find((s) => s.id === 'push_burst')
    expect(pushSig?.score).toBeGreaterThanOrEqual(60)

    const rebaseEvents: GitHubEventRecord[] = Array.from({ length: 3 }, (_, i) => ({
      id: `rb-${i}`,
      type: 'PushEvent',
      createdAt: new Date(base + i * 10_000).toISOString(),
      repo: 'eozkahq/lens',
    }))
    const rebaseRes = analyzeEvents('human-dev', rebaseEvents)
    const rebaseSig = rebaseRes.signals.find((s) => s.id === 'push_burst')
    expect(rebaseSig?.score).toBe(0)
  })
})
