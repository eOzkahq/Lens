import { computeSignals } from './signals.js'
import type {
  ClassificationLabel,
  ContributorShiftReport,
  GitHubEventRecord,
  RepoPullRequestScan,
  RepoShiftTimelinePoint,
  ShiftSeverity,
  ShiftedSignalDelta,
} from './types.js'

export function classifyScore(
  score: number,
  eventCount: number,
): ClassificationLabel {
  if (eventCount < 5) return 'insufficient-data'
  if (score >= 62) return 'automation'
  if (score >= 32) return 'mixed'
  return 'organic'
}

/**
 * Compares a contributor's recent activity window against their baseline window
 * to catch sudden behavioral shifts from organic to mixed/automated.
 */
export function detectContributorShift(
  events: GitHubEventRecord[],
  recentWindowDays = 14,
): ContributorShiftReport {
  if (events.length < 10) {
    return {
      detected: false,
      severity: 'none',
      baselineScore: 0,
      recentScore: 0,
      delta: 0,
      baselineClassification: 'insufficient-data',
      recentClassification: 'insufficient-data',
      baselineWindowLabel: 'baseline',
      recentWindowLabel: `last ${recentWindowDays}d`,
      baselineEvents: 0,
      recentEvents: events.length,
      shiftedSignals: [],
      summary: 'Insufficient event history (<10 events) to evaluate behavioral shift.',
    }
  }

  const sorted = [...events].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  )
  const latestTs = new Date(sorted[sorted.length - 1].createdAt).getTime()
  const cutoffTs = latestTs - recentWindowDays * 24 * 60 * 60 * 1000

  let baselineEvents = sorted.filter((e) => new Date(e.createdAt).getTime() < cutoffTs)
  let recentEvents = sorted.filter((e) => new Date(e.createdAt).getTime() >= cutoffTs)
  let baselineLabel = `prior to ${recentWindowDays}d`
  let recentLabel = `last ${recentWindowDays}d`

  // If all events fall inside the recent window, split chronologically 50/50
  if (baselineEvents.length < 5 || recentEvents.length < 5) {
    const mid = Math.floor(sorted.length / 2)
    baselineEvents = sorted.slice(0, mid)
    recentEvents = sorted.slice(mid)
    baselineLabel = 'earlier half'
    recentLabel = 'recent half'
  }

  const base = computeSignals(baselineEvents)
  const recent = computeSignals(recentEvents)

  const delta = recent.compositeScore - base.compositeScore
  const baseClass = classifyScore(base.compositeScore, baselineEvents.length)
  const recentClass = classifyScore(recent.compositeScore, recentEvents.length)

  const shiftedSignals: ShiftedSignalDelta[] = recent.signals
    .map((sig, idx) => {
      const baseSig = base.signals[idx]
      return {
        id: sig.id,
        name: sig.name,
        baselineScore: baseSig.score,
        recentScore: sig.score,
        delta: sig.score - baseSig.score,
      }
    })
    .filter((s) => Math.abs(s.delta) >= 15)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))

  const flippedUpward =
    baseClass === 'organic' &&
    (recentClass === 'mixed' || recentClass === 'automation')

  let severity: ShiftSeverity = 'none'
  if (delta >= 28 || (flippedUpward && delta >= 18)) {
    severity = 'alert'
  } else if (delta >= 15 || flippedUpward) {
    severity = 'watch'
  }

  const detected = severity !== 'none'
  let summary = 'No significant behavioral shift detected between baseline and recent activity.'
  if (severity === 'alert') {
    summary = `Behavioral shift ALERT: score jumped +${delta} pts (${base.compositeScore} -> ${recent.compositeScore}, ${baseClass} -> ${recentClass}).`
  } else if (severity === 'watch') {
    summary = `Behavioral shift WATCH: score increased +${delta} pts (${base.compositeScore} -> ${recent.compositeScore}).`
  }

  return {
    detected,
    severity,
    baselineScore: base.compositeScore,
    recentScore: recent.compositeScore,
    delta,
    baselineClassification: baseClass,
    recentClassification: recentClass,
    baselineWindowLabel: baselineLabel,
    recentWindowLabel: recentLabel,
    baselineEvents: baselineEvents.length,
    recentEvents: recentEvents.length,
    shiftedSignals,
    summary,
  }
}

/**
 * Aggregates repository PRs by day and flags sudden spikes in automation share.
 */
export function buildRepoShiftTimeline(pullRequests: RepoPullRequestScan[]): {
  timeline: RepoShiftTimelinePoint[]
  shiftAlert: {
    detected: boolean
    severity: ShiftSeverity
    latestAutomationShare: number
    baselineAutomationShare: number
    delta: number
    summary: string
  }
} {
  const byDay = new Map<string, RepoPullRequestScan[]>()
  for (const pr of pullRequests) {
    const day = pr.createdAt.slice(0, 10)
    const list = byDay.get(day) ?? []
    list.push(pr)
    byDay.set(day, list)
  }

  const days = [...byDay.keys()].sort()
  const rawPoints = days.map((date) => {
    const prs = byDay.get(date)!
    const organic = prs.filter((p) => p.analysis.classification === 'organic').length
    const mixed = prs.filter((p) => p.analysis.classification === 'mixed').length
    const automation = prs.filter((p) => p.analysis.classification === 'automation').length
    const insufficientData = prs.filter(
      (p) => p.analysis.classification === 'insufficient-data',
    ).length
    const totalPrs = prs.length
    const automationShare = totalPrs > 0 ? Number((automation / totalPrs).toFixed(3)) : 0
    const mixedOrAutoShare =
      totalPrs > 0 ? Number(((automation + mixed) / totalPrs).toFixed(3)) : 0

    return {
      date,
      totalPrs,
      organic,
      mixed,
      automation,
      insufficientData,
      automationShare,
      mixedOrAutoShare,
      shiftSpike: false,
    }
  })

  if (rawPoints.length < 2) {
    const latestShare = rawPoints[0]?.automationShare ?? 0
    return {
      timeline: rawPoints,
      shiftAlert: {
        detected: false,
        severity: 'none',
        latestAutomationShare: latestShare,
        baselineAutomationShare: latestShare,
        delta: 0,
        summary: 'Need multiple days of PR activity to detect repo-level automation shifts.',
      },
    }
  }

  const baselinePoints = rawPoints.slice(0, -1)
  const latestPoint = rawPoints[rawPoints.length - 1]
  const baselineMean =
    baselinePoints.reduce((sum, p) => sum + p.automationShare, 0) /
    baselinePoints.length
  const variance =
    baselinePoints.reduce(
      (sum, p) => sum + Math.pow(p.automationShare - baselineMean, 2),
      0,
    ) / baselinePoints.length
  const stdDev = Math.sqrt(variance)

  const timeline = rawPoints.map((pt, idx) => {
    if (idx === 0) return pt
    const prior = rawPoints.slice(0, idx)
    const priorMean =
      prior.reduce((sum, p) => sum + p.automationShare, 0) / prior.length
    const isSpike =
      pt.automationShare - priorMean >= 0.25 && pt.automation >= 2
    return { ...pt, shiftSpike: isSpike }
  })

  const delta = Number((latestPoint.automationShare - baselineMean).toFixed(3))
  const zScore = stdDev > 0 ? delta / stdDev : delta > 0.25 ? 3 : 0

  let severity: ShiftSeverity = 'none'
  if ((delta >= 0.3 || zScore >= 2.0) && latestPoint.automation >= 2) {
    severity = 'alert'
  } else if (delta >= 0.15 && latestPoint.automation >= 1) {
    severity = 'watch'
  }

  const detected = severity !== 'none'
  const summary = detected
    ? `Repo automation share shifted +${Math.round(delta * 100)}% (${Math.round(baselineMean * 100)}% baseline -> ${Math.round(latestPoint.automationShare * 100)}% on ${latestPoint.date}).`
    : `Repo automation share is stable (${Math.round(latestPoint.automationShare * 100)}% vs ${Math.round(baselineMean * 100)}% baseline).`

  return {
    timeline,
    shiftAlert: {
      detected,
      severity,
      latestAutomationShare: latestPoint.automationShare,
      baselineAutomationShare: Number(baselineMean.toFixed(3)),
      delta,
      summary,
    },
  }
}
