import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

export interface RawEventLike {
  id: string
  type: string
  createdAt: string
  repo: string
  action?: string
  prTitle?: string
  prNumber?: number
  refType?: string
  ref?: string
  commentBody?: string
  merged?: boolean
  pushSize?: number
}

function shortHash(value: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${value}`).digest('hex').slice(0, 8)
}

function scrubSensitiveText(text: string): string {
  return text
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[email]')
    .replace(/\b(gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '[token]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [token]')
    .replace(/https?:\/\/[^\s)]+/gi, '[url]')
}

/**
 * Deterministically anonymizes GitHub event records for regression fixtures.
 * Preserves event types, timestamps, relative intervals, and repo grouping.
 */
export function obfuscateEvents(
  events: RawEventLike[],
  salt = 'eozkahq-lens-fixture',
): RawEventLike[] {
  const repoMap = new Map<string, string>()

  return events.map((ev, index) => {
    let anonRepo = repoMap.get(ev.repo)
    if (!anonRepo) {
      const id = shortHash(ev.repo, salt)
      anonRepo = `org-${id.slice(0, 4)}/repo-${id.slice(4, 8)}`
      repoMap.set(ev.repo, anonRepo)
    }

    return {
      ...ev,
      id: `evt-${String(index + 1).padStart(4, '0')}-${shortHash(ev.id, salt)}`,
      repo: anonRepo,
      ...(ev.prTitle ? { prTitle: scrubSensitiveText(ev.prTitle) } : {}),
      ...(ev.commentBody ? { commentBody: scrubSensitiveText(ev.commentBody) } : {}),
    }
  })
}

function runCli(): void {
  const [inputPath, outputPath] = process.argv.slice(2)
  if (!inputPath || !outputPath) {
    console.error('Usage: tsx scripts/obfuscate-fixture.ts <input.json> <output.json>')
    process.exit(1)
  }

  const raw = JSON.parse(readFileSync(inputPath, 'utf8')) as RawEventLike[]
  const scrubbed = obfuscateEvents(raw, process.env.FIXTURE_SALT ?? 'eozkahq-lens-fixture')
  writeFileSync(outputPath, `${JSON.stringify(scrubbed, null, 2)}\n`, 'utf8')
  console.log(`Wrote ${scrubbed.length} anonymized events to ${outputPath}`)
}

if (process.argv[1]?.endsWith('obfuscate-fixture.ts')) {
  runCli()
}
