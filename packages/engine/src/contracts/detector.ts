import type { GitHubEventRecord, GitHubUserProfile } from '../types.js'
import type {
  EvidenceItem,
  IntelligenceReport,
  IntelligenceSubject,
  ScanProfile,
} from './intelligence.js'

export interface DetectorContext {
  subject: IntelligenceSubject
  scanProfile: ScanProfile
  events: GitHubEventRecord[]
  profile?: GitHubUserProfile
  prBody?: string
  prTemplate?: string
}

export interface DetectorResult {
  detectorId: string
  score: number
  evidence: EvidenceItem[]
}

export interface BehavioralDetector {
  id: string
  name: string
  category: string
  version: string
  supportedSubjects: IntelligenceSubject['type'][]
  profiles: ScanProfile[]
  run(ctx: DetectorContext): Promise<DetectorResult> | DetectorResult
}

export type PolicyMode = 'observe' | 'annotate' | 'enforce' | 'report'

export interface PolicyDecision {
  mode: PolicyMode
  labelsToAdd: string[]
  shouldComment: boolean
  shouldClose: boolean
  reasons: string[]
}

export interface PolicyEngine {
  evaluate(report: IntelligenceReport): PolicyDecision
}
