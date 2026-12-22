import { randomUUID } from 'node:crypto'
import { analyzeEvents, analyzeUser } from './analyzer.js'
import type {
  DetectorStatusEntry,
  EvidenceItem,
  EvidenceSeverity,
  IntelligenceReport,
  ScanRequest,
  ScoringDimensions,
} from './contracts/index.js'
import { sanitizeUntrustedText, withDeadline } from './security/boundaries.js'
import { analyzePrText } from './text-analyzer.js'
import { analyzeCodeChanges, type ChangedFileInput } from './code-analyzer.js'
import { matchAgentAttribution } from './registry/agent-registry.js'
import type { AccountAnalysis, GitHubEventRecord, GitHubUserProfile } from './types.js'

export const ENGINE_VERSION = '0.2.0'
export const DETECTOR_VERSION = '0.2.0'

function scoreToSeverity(score: number): EvidenceSeverity {
  if (score >= 85) return 'critical'
  if (score >= 65) return 'high'
  if (score >= 40) return 'medium'
  if (score >= 15) return 'low'
  return 'info'
}

function buildEvidenceFromAccount(
  analysis: AccountAnalysis,
  events: GitHubEventRecord[],
): EvidenceItem[] {
  const eventRefs = events.slice(0, 10).map((e) => e.id)
  const observedAt = analysis.analyzedAt

  return analysis.signals
    .filter((s) => s.score > 0)
    .map((sig) => ({
      id: `ev-${sig.id}`,
      detectorId: sig.id,
      category: sig.category,
      severity: scoreToSeverity(sig.score),
      points: sig.weightedContribution,
      confidence: analysis.confidence,
      detail: sig.explanation,
      eventRefs,
      observedAt,
      metadata: {
        rawMetric: sig.rawMetric,
        unit: sig.unit,
        weight: sig.weight,
        evidence: sig.evidence,
      },
    }))
}

function computeDimensions(
  analysis: AccountAnalysis,
  prTextScore = 0,
): ScoringDimensions {
  const accountSignals = analysis.signals.filter((s) => s.category === 'account')
  const accountPenalty =
    accountSignals.length > 0
      ? accountSignals.reduce((sum, s) => sum + s.score, 0) / accountSignals.length
      : 0

  const identityIntegrity = Math.max(0, Math.min(100, Math.round(100 - accountPenalty)))
  const agentAttribution = analysis.score
  const behavioralRisk = Math.round(
    (analysis.signals
      .filter((s) => s.category === 'temporal' || s.category === 'workflow')
      .reduce((sum, s) => sum + s.score, 0) /
      Math.max(
        1,
        analysis.signals.filter(
          (s) => s.category === 'temporal' || s.category === 'workflow',
        ).length,
      )) *
      0.85 +
      (analysis.shift.detected ? 15 : 0),
  )

  return {
    identityIntegrity,
    agentAttribution,
    behavioralRisk: Math.min(100, behavioralRisk),
    prRisk: prTextScore > 0 ? Math.round((analysis.score + prTextScore) / 2) : analysis.score,
    codeRisk: 0, // Reserved for Phase 3 code-analyzer
    confidence: analysis.confidence,
  }
}

export interface RunScanOptions {
  token?: string
  deadlineMs?: number
  events?: GitHubEventRecord[]
  profile?: GitHubUserProfile
  prBody?: string
  prTemplate?: string
  files?: ChangedFileInput[]
  commitMessages?: string[]
}

/**
 * Phase 0 Scan Orchestrator: converts a ScanRequest into a traceable IntelligenceReport
 * with strict deadline enforcement and graceful partial degradation.
 */
export async function runIntelligenceScan(
  request: ScanRequest,
  options: RunScanOptions = {},
): Promise<IntelligenceReport> {
  const startedAt = Date.now()
  const generatedAt = new Date().toISOString()
  const deadlineMs = options.deadlineMs ?? 8000

  let accountAnalysis: AccountAnalysis | undefined
  const missingAnalyzers: string[] = []
  let partial = false
  let degradationReason: string | undefined

  const maxPages =
    request.scanProfile === 'quick' ? 1 : request.scanProfile === 'deep' ? 3 : 2

  if (request.subject.type === 'account') {
    const work = options.events
      ? Promise.resolve(
          analyzeEvents(request.subject.username, options.events, {
            profile: options.profile,
          }),
        )
      : analyzeUser(request.subject.username, {
          token: options.token,
          maxPages,
        })

    const res = await withDeadline(work, deadlineMs)
    if (res.timedOut) {
      partial = true
      missingAnalyzers.push('account-behavioral-suite')
      degradationReason = `Synchronous deadline (${deadlineMs}ms) exceeded`
    } else {
      accountAnalysis = res.value
    }
  } else {
    partial = true
    missingAnalyzers.push(`${request.subject.type}-analyzer`)
    degradationReason = `Full ${request.subject.type} intelligence scheduled for Phase 3`
  }

  let prTextScore = 0
  const extraEvidence: EvidenceItem[] = []
  if (options.prBody) {
    const safeBody = sanitizeUntrustedText(options.prBody)
    const textRes = analyzePrText(safeBody, { prTemplate: options.prTemplate })
    prTextScore = textRes.score
    for (const hit of textRes.signals) {
      extraEvidence.push({
        id: `ev-text-${hit.id}`,
        detectorId: `text:${hit.id}`,
        category: 'content',
        severity: scoreToSeverity(hit.score * 2),
        points: hit.score,
        confidence: textRes.confidence,
        detail: `${hit.name}: ${hit.evidence}`,
        eventRefs: [],
        observedAt: generatedAt,
      })
    }
  }

  const baseAnalysis =
    accountAnalysis ?? analyzeEvents('unknown', options.events ?? [])

  let codeRisk = 0
  if (options.files && options.files.length > 0) {
    const codeRes = analyzeCodeChanges({
      files: options.files,
      commitMessages: options.commitMessages,
    })
    codeRisk = codeRes.codeRisk
    extraEvidence.push(...codeRes.evidence)
  }

  const branches = (options.events ?? [])
    .filter((e) => e.type === 'CreateEvent' && e.refType === 'branch' && e.ref)
    .map((e) => e.ref!)
  const registryMatches = matchAgentAttribution({
    username: request.subject.type === 'account' ? request.subject.username : undefined,
    branches,
    commitMessages: options.commitMessages,
  })
  for (const m of registryMatches) {
    extraEvidence.push({
      id: `ev-registry-${m.agentId}`,
      detectorId: `registry:${m.agentId}`,
      category: 'registry',
      severity: m.tier === 'verified' ? 'high' : 'medium',
      points: Math.round(m.confidence * 50),
      confidence: m.confidence,
      detail: `Agent registry match (${m.tier}): ${m.agentName} — ${m.matchedSignals.join('; ')}`,
      eventRefs: [],
      observedAt: generatedAt,
    })
  }
  const enabled = request.enabledDetectors
    ? new Set(request.enabledDetectors)
    : null
  const excluded = new Set(request.excludedDetectors ?? [])

  const detectorStatus: DetectorStatusEntry[] = baseAnalysis.signals.map((sig) => {
    const isSkipped =
      (enabled && !enabled.has(sig.id)) || excluded.has(sig.id)
    return {
      detectorId: sig.id,
      status: partial ? 'degraded' : isSkipped ? 'skipped' : 'ok',
      durationMs: 0,
      ...(isSkipped ? { reason: 'Filtered by ScanRequest' } : {}),
    }
  })

  const filteredSignals = baseAnalysis.signals.filter((sig) => {
    if (enabled && !enabled.has(sig.id)) return false
    if (excluded.has(sig.id)) return false
    return true
  })

  const filteredAnalysis: AccountAnalysis = {
    ...baseAnalysis,
    signals: filteredSignals,
  }

  const events = options.events ?? []
  const evidence = [
    ...buildEvidenceFromAccount(filteredAnalysis, events),
    ...extraEvidence,
  ]
  const dimensions = {
    ...computeDimensions(filteredAnalysis, prTextScore),
    codeRisk,
  }

  return {
    reportId: randomUUID(),
    version: ENGINE_VERSION,
    detectorVersion: DETECTOR_VERSION,
    configurationVersion: request.configurationVersion,
    generatedAt,
    analysisDurationMs: Date.now() - startedAt,
    subject: request.subject,
    dimensions,
    classification: filteredAnalysis.classification,
    evidence,
    eventRefs: events.slice(0, 25).map((e) => e.id),
    freshness: {
      observedAt: generatedAt,
      ttlSeconds: request.scanProfile === 'quick' ? 1800 : 3600,
    },
    detectorStatus,
    scoringExplanation: `Composite agentAttribution=${dimensions.agentAttribution}/100 across ${filteredSignals.length} detectors (shift=${filteredAnalysis.shift.severity}).`,
    provenance: {
      requestedBy: request.requestedBy,
      scanProfile: request.scanProfile,
      engine: `@eozkahq/lens-engine@${ENGINE_VERSION}`,
    },
    degradation: {
      partial,
      missingAnalyzers,
      ...(degradationReason ? { reason: degradationReason } : {}),
    },
    shift: filteredAnalysis.shift,
  }
}
