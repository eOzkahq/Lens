import { describe, expect, it } from 'vitest'
import { analyzeEvents } from '../packages/engine/src/index.js'
import { obfuscateEvents } from './obfuscate-fixture.js'
import type { GitHubEventRecord } from '../packages/engine/src/types.js'

describe('scripts/obfuscate-fixture', () => {
  it('scrubs emails, tokens, URLs, and repo slugs while preserving behavioral scores', () => {
    const base = Date.parse('2026-12-01T00:00:00Z')
    const raw: GitHubEventRecord[] = Array.from({ length: 6 }, (_, i) => [
      {
        id: `real-fork-${i}`,
        type: 'ForkEvent',
        createdAt: new Date(base + i * 40_000).toISOString(),
        repo: `private-org/secret-repo-${i}`,
      },
      {
        id: `real-pr-${i}`,
        type: 'PullRequestEvent',
        action: 'opened',
        createdAt: new Date(base + i * 40_000 + 15_000).toISOString(),
        repo: `private-org/secret-repo-${i}`,
        prTitle: `Fix typo for dev@example.com with ghp_1234567890abcdefghij https://internal.local/${i}`,
      },
    ]).flat()

    const scrubbed = obfuscateEvents(raw, 'unit-test-salt')
    const serialized = JSON.stringify(scrubbed)

    expect(serialized).not.toContain('private-org')
    expect(serialized).not.toContain('dev@example.com')
    expect(serialized).not.toContain('ghp_1234567890abcdefghij')
    expect(serialized).not.toContain('https://internal.local')

    const beforeScore = analyzeEvents('alice', raw).score
    const afterScore = analyzeEvents('anon', scrubbed).score
    expect(afterScore).toBe(beforeScore)
  })
})
