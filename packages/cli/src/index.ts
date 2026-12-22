#!/usr/bin/env node
import {
  analyzeUser,
  formatReportAsCsv,
  formatReportAsJson,
  formatReportAsSarif,
  runIntelligenceScan,
  scanRepository,
} from '@eozkahq/lens-engine'

function printUsage(): void {
  console.log(`
eozkahq/lens — Explainable GitHub automation & shift scanner

Usage:
  lens user <username> [--json] [--format json|sarif|csv] [--token <token>]
  lens repo <owner/repo> [--max-prs 25] [--json] [--token <token>]
`)
}

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name)
  if (idx === -1) return undefined
  return args[idx + 1]
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const command = args[0]
  const target = args[1]

  if (!command || !target || command === '--help' || command === '-h') {
    printUsage()
    process.exit(0)
  }

  const asJson = args.includes('--json')
  const format = getFlag(args, '--format')
  const token = getFlag(args, '--token') || process.env.GITHUB_TOKEN

  if (command === 'user') {
    if (format === 'json' || format === 'sarif' || format === 'csv') {
      const report = await runIntelligenceScan(
        {
          subject: { type: 'account', username: target, userId: 0 },
          scanProfile: 'standard',
          configurationVersion: '1',
          requestedBy: 'lens-cli',
        },
        { token },
      )
      if (format === 'sarif') console.log(formatReportAsSarif(report))
      else if (format === 'csv') console.log(formatReportAsCsv(report))
      else console.log(formatReportAsJson(report))
      return
    }

    const result = await analyzeUser(target, { token })
    if (asJson) {
      console.log(JSON.stringify(result, null, 2))
      return
    }

    console.log(`\n=== LENS USER REPORT: @${result.username} ===`)
    console.log(
      `Classification : ${result.classification.toUpperCase()} (Score: ${result.score}/100, Confidence: ${Math.round(result.confidence * 100)}%)`,
    )
    console.log(
      `Activity       : ${result.eventCount} public events across ${result.activeDays} active day(s)`,
    )
    console.log(
      `Shift Status   : ${result.shift.severity.toUpperCase()} (${result.shift.delta >= 0 ? '+' : ''}${result.shift.delta} pts) — ${result.shift.summary}`,
    )
    console.log('\nSignal Breakdown:')
    for (const sig of result.signals) {
      const bar = '#'.repeat(Math.round(sig.score / 5)).padEnd(20, '.')
      console.log(
        `  - ${sig.name.padEnd(28)} [${bar}] ${String(sig.score).padStart(3)}/100  (${sig.rawMetric} ${sig.unit})`,
      )
      console.log(`    ${sig.explanation}`)
    }

    if (result.evidenceSummary.length > 0) {
      console.log('\nKey Evidence:')
      for (const item of result.evidenceSummary) {
        console.log(`  * ${item}`)
      }
    }
    console.log('')
    return
  }

  if (command === 'repo') {
    const [owner, repo] = target.split('/')
    if (!owner || !repo) {
      console.error('Error: repo target must be in owner/repo format.')
      process.exit(1)
    }

    const maxPrsRaw = getFlag(args, '--max-prs')
    const maxPrs = maxPrsRaw ? Number(maxPrsRaw) : 25
    const result = await scanRepository(owner, repo, { token, maxPrs })

    if (asJson) {
      console.log(JSON.stringify(result, null, 2))
      return
    }

    console.log(`\n=== LENS REPO REPORT: ${result.owner}/${result.repo} ===`)
    console.log(`PRs Scanned    : ${result.totalPrs}`)
    console.log(
      `Distribution   : Organic=${result.distribution.organic}, Mixed=${result.distribution.mixed}, Automation=${result.distribution.automation}, Insufficient=${result.distribution.insufficientData}`,
    )
    console.log(
      `Repo Shift     : ${result.shiftAlert.severity.toUpperCase()} — ${result.shiftAlert.summary}`,
    )
    console.log('\nRecent Pull Requests:')
    for (const pr of result.pullRequests) {
      const shiftFlag = pr.analysis.shiftDetected
        ? ` [SHIFT:${pr.analysis.shiftSeverity.toUpperCase()} ${pr.analysis.shiftDelta >= 0 ? '+' : ''}${pr.analysis.shiftDelta}]`
        : ''
      console.log(
        `  #${String(pr.number).padEnd(5)} @${pr.author.login.padEnd(20)} ${pr.analysis.classification.padEnd(17)} (${String(pr.analysis.score).padStart(3)}/100)${shiftFlag}  ${pr.title}`,
      )
    }
    console.log('')
    return
  }

  console.error(`Unknown command: ${command}`)
  printUsage()
  process.exit(1)
}

main().catch((err) => {
  console.error('Lens CLI failed:', err instanceof Error ? err.message : err)
  process.exit(1)
})
