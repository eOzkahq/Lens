import type { ClassificationLabel, ContributorShiftReport } from '../types.js'

export type IntelligenceSubject =
  | { type: 'account'; username: string; userId: number }
  | { type: 'pull_request'; repository: string; number: number; headSha: string }
  | { type: 'repository'; repository: string; repositoryId: number }
  | { type: 'commit'; repository: string; sha: string }

export type ScanProfile = 'quick' | 'standard' | 'deep'

export interface ScanRequest {
  subject: IntelligenceSubject
  scanProfile: ScanProfile
  enabledDetectors?: string[]
  excludedDetectors?: string[]
  configurationVersion: string
  requestedBy: string
}

export type EvidenceSeverity = 'info' | 'low' | 'medium' | 'high' | 'critical'

export interface EvidenceItem {
  id: string
  detectorId: string
  category: string
  severity: EvidenceSeverity
  points: number
  confidence: number
  detail: string
  eventRefs: string[]
  observedAt: string
  metadata?: Record<string, unknown>
}

export interface ScoringDimensions {
  /** Consistency, completeness, and credibility of observable account identity signals (0-100) */
  identityIntegrity: number
  /** Likelihood / strength of AI-agent involvement (0-100) */
  agentAttribution: number
  /** Suspiciousness of observed account behavior (0-100) */
  behavioralRisk: number
  /** Suspiciousness of PR activity (0-100) */
  prRisk: number
  /** Suspiciousness of code-change patterns (0-100) */
  codeRisk: number
  /** Reliability of the available evidence (0-1) */
  confidence: number
}

export interface DetectorStatusEntry {
  detectorId: string
  status: 'ok' | 'skipped' | 'degraded' | 'error'
  durationMs: number
  reason?: string
}

export interface DegradationReport {
  partial: boolean
  missingAnalyzers: string[]
  reason?: string
}

export interface IntelligenceReport {
  reportId: string
  version: string
  detectorVersion: string
  configurationVersion: string
  generatedAt: string
  analysisDurationMs: number
  subject: IntelligenceSubject
  dimensions: ScoringDimensions
  classification: ClassificationLabel
  evidence: EvidenceItem[]
  eventRefs: string[]
  freshness: {
    observedAt: string
    ttlSeconds: number
  }
  detectorStatus: DetectorStatusEntry[]
  scoringExplanation: string
  provenance: {
    requestedBy: string
    scanProfile: ScanProfile
    engine: string
  }
  degradation: DegradationReport
  shift?: ContributorShiftReport
}
