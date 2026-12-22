export type ClassificationLabel =
  | 'organic'
  | 'mixed'
  | 'automation'
  | 'insufficient-data'

export type ShiftSeverity = 'none' | 'watch' | 'alert'

export type SignalCategory =
  | 'account'
  | 'temporal'
  | 'workflow'
  | 'collaboration'
  | 'content'

export interface GitHubUserProfile {
  login: string
  createdAt: string
  publicRepos: number
  followers: number
  type: 'User' | 'Bot' | 'Organization'
  accountAgeDays: number
}

export interface GitHubEventRecord {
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

export interface SignalBreakdown {
  id: string
  name: string
  category: SignalCategory
  /** Normalized 0..100 score where higher = stronger automation signal */
  score: number
  /** Weight in overall composite score (0..1, sums to 1 across active signals) */
  weight: number
  /** score * weight */
  weightedContribution: number
  rawMetric: number | string
  unit: string
  explanation: string
  evidence: string[]
}

export interface ShiftedSignalDelta {
  id: string
  name: string
  baselineScore: number
  recentScore: number
  delta: number
}

export interface ContributorShiftReport {
  detected: boolean
  severity: ShiftSeverity
  baselineScore: number
  recentScore: number
  delta: number
  baselineClassification: ClassificationLabel
  recentClassification: ClassificationLabel
  baselineWindowLabel: string
  recentWindowLabel: string
  baselineEvents: number
  recentEvents: number
  shiftedSignals: ShiftedSignalDelta[]
  summary: string
}

export interface AccountAnalysis {
  username: string
  analyzedAt: string
  score: number
  confidence: number
  classification: ClassificationLabel
  eventCount: number
  activeDays: number
  profile?: GitHubUserProfile
  signals: SignalBreakdown[]
  shift: ContributorShiftReport
  evidenceSummary: string[]
  events?: GitHubEventRecord[]
}

export interface TextSignalHit {
  id: string
  name: string
  score: number
  evidence: string
}

export interface TextAnalysisResult {
  classification: ClassificationLabel
  /** 0..100 where higher = stronger automation/LLM-generated text signal */
  score: number
  confidence: number
  wordCount: number
  signals: TextSignalHit[]
  summary: string
}

export type LensMode = 'full' | 'labels' | 'comment' | 'silent'

export type AuthorAssociation =
  | 'OWNER'
  | 'MEMBER'
  | 'COLLABORATOR'
  | 'CONTRIBUTOR'
  | 'FIRST_TIMER'
  | 'FIRST_TIME_CONTRIBUTOR'
  | 'NONE'

export interface LensRepoConfig {
  version: number
  mode: LensMode
  allowedUsers: string[]
  trustedAuthorAssociations: AuthorAssociation[]
  autoClose: boolean
  autoCloseClassifications: ClassificationLabel[]
  honeypot: boolean
  commentOnOrganic: boolean
  analyzeText: boolean
  scan: {
    pullRequests: boolean
    issues: boolean
  }
  labels: {
    organic?: string
    mixed: string
    automation: string
    shiftAlert: string
  }
}

export interface RepoPullRequestScan {
  number: number
  title: string
  url: string
  state: 'open' | 'closed' | 'merged'
  createdAt: string
  author: {
    login: string
    avatarUrl?: string
  }
  analysis: {
    score: number
    classification: ClassificationLabel
    confidence: number
    topSignals: Array<{ id: string; name: string; score: number }>
    shiftDetected: boolean
    shiftSeverity: ShiftSeverity
    shiftDelta: number
  }
}

export interface RepoShiftTimelinePoint {
  date: string
  totalPrs: number
  organic: number
  mixed: number
  automation: number
  insufficientData: number
  automationShare: number
  mixedOrAutoShare: number
  shiftSpike: boolean
}

export interface RepoScanResult {
  owner: string
  repo: string
  scannedAt: string
  totalPrs: number
  distribution: {
    organic: number
    mixed: number
    automation: number
    insufficientData: number
  }
  shiftAlert: {
    detected: boolean
    severity: ShiftSeverity
    latestAutomationShare: number
    baselineAutomationShare: number
    delta: number
    summary: string
  }
  timeline: RepoShiftTimelinePoint[]
  pullRequests: RepoPullRequestScan[]
}

export interface AnalyzeOptions {
  token?: string
  showEvents?: boolean
  maxPages?: number
  recentWindowDays?: number
}

export interface ScanRepoOptions {
  token?: string
  maxPrs?: number
  state?: 'open' | 'closed' | 'all'
}
