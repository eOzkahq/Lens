import {
  createGitHubClient,
  fetchRepoPullRequests,
  fetchUserPublicEvents,
  fetchUserProfile,
} from './github.js'
import {
  buildRepoShiftTimeline,
  classifyScore,
  detectContributorShift,
} from './shift.js'
import { computeSignals } from './signals.js'
import type {
  AccountAnalysis,
  AnalyzeOptions,
  GitHubEventRecord,
  GitHubUserProfile,
  RepoPullRequestScan,
  RepoScanResult,
  ScanRepoOptions,
} from './types.js'

function computeConfidence(eventCount: number, activeDays: number): number {
  if (eventCount < 5) return 0.15
  const countFactor = Math.min(1, eventCount / 60)
  const dayFactor = Math.min(1, activeDays / 14)
  return Number((0.35 + countFactor * 0.45 + dayFactor * 0.2).toFixed(2))
}

/**
 * Pure deterministic analysis of a GitHub event stream (no network calls).
 */
export function analyzeEvents(
  username: string,
  events: GitHubEventRecord[],
  options: Pick<AnalyzeOptions, 'showEvents' | 'recentWindowDays'> & {
    profile?: GitHubUserProfile
  } = {},
): AccountAnalysis {
  const { signals, compositeScore } = computeSignals(events, options.profile)
  const classification = classifyScore(compositeScore, events.length)
  const activeDays = new Set(events.map((e) => e.createdAt.slice(0, 10))).size
  const confidence = computeConfidence(events.length, activeDays)
  const shift = detectContributorShift(events, options.recentWindowDays ?? 14)

  const evidenceSummary = signals
    .filter((s) => s.score >= 35)
    .sort((a, b) => b.weightedContribution - a.weightedContribution)
    .flatMap((s) => (s.evidence.length > 0 ? s.evidence : [s.explanation]))
    .slice(0, 6)

  return {
    username: username.replace(/^@/, '').trim(),
    analyzedAt: new Date().toISOString(),
    score: compositeScore,
    confidence,
    classification,
    eventCount: events.length,
    activeDays,
    ...(options.profile ? { profile: options.profile } : {}),
    signals,
    shift,
    evidenceSummary,
    ...(options.showEvents ? { events } : {}),
  }
}

/**
 * Fetches public GitHub profile + events for a user and runs full explainable + shift analysis.
 */
export async function analyzeUser(
  username: string,
  options: AnalyzeOptions = {},
): Promise<AccountAnalysis> {
  const octokit = createGitHubClient(options.token)
  const [profile, events] = await Promise.all([
    fetchUserProfile(octokit, username).catch(() => undefined),
    fetchUserPublicEvents(octokit, username, options.maxPages ?? 3),
  ])
  return analyzeEvents(username, events, { ...options, profile })
}

/**
 * Scans recent pull requests in a repository, deduplicates author lookups,
 * and computes repo-level automation distribution + shift alerts.
 */
export async function scanRepository(
  owner: string,
  repo: string,
  options: ScanRepoOptions = {},
): Promise<RepoScanResult> {
  const octokit = createGitHubClient(options.token)
  const prs = await fetchRepoPullRequests(octokit, owner, repo, {
    maxPrs: options.maxPrs ?? 25,
    state: options.state ?? 'all',
  })

  const uniqueAuthors = [...new Set(prs.map((p) => p.authorLogin))]
  const authorCache = new Map<string, AccountAnalysis>()

  // Analyze unique authors with small concurrency batches
  const batchSize = 4
  for (let i = 0; i < uniqueAuthors.length; i += batchSize) {
    const batch = uniqueAuthors.slice(i, i + batchSize)
    const results = await Promise.all(
      batch.map(async (login) => {
        try {
          const analysis = await analyzeUser(login, {
            token: options.token,
            maxPages: 2,
          })
          return [login, analysis] as const
        } catch {
          return [
            login,
            analyzeEvents(login, []),
          ] as const
        }
      }),
    )
    for (const [login, analysis] of results) {
      authorCache.set(login, analysis)
    }
  }

  const pullRequests: RepoPullRequestScan[] = prs.map((pr) => {
    const authorAnalysis = authorCache.get(pr.authorLogin)!
    const topSignals = [...authorAnalysis.signals]
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((s) => ({ id: s.id, name: s.name, score: s.score }))

    return {
      number: pr.number,
      title: pr.title,
      url: pr.url,
      state: pr.state,
      createdAt: pr.createdAt,
      author: {
        login: pr.authorLogin,
        avatarUrl: pr.authorAvatarUrl,
      },
      analysis: {
        score: authorAnalysis.score,
        classification: authorAnalysis.classification,
        confidence: authorAnalysis.confidence,
        topSignals,
        shiftDetected: authorAnalysis.shift.detected,
        shiftSeverity: authorAnalysis.shift.severity,
        shiftDelta: authorAnalysis.shift.delta,
      },
    }
  })

  const distribution = {
    organic: pullRequests.filter((p) => p.analysis.classification === 'organic').length,
    mixed: pullRequests.filter((p) => p.analysis.classification === 'mixed').length,
    automation: pullRequests.filter((p) => p.analysis.classification === 'automation').length,
    insufficientData: pullRequests.filter(
      (p) => p.analysis.classification === 'insufficient-data',
    ).length,
  }

  const { timeline, shiftAlert } = buildRepoShiftTimeline(pullRequests)

  return {
    owner,
    repo,
    scannedAt: new Date().toISOString(),
    totalPrs: pullRequests.length,
    distribution,
    shiftAlert,
    timeline,
    pullRequests,
  }
}
