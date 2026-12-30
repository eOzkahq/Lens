import type {
  GitHubEventRecord,
  GitHubUserProfile,
  SignalBreakdown,
} from './types.js'

const SIGNAL_WEIGHTS = {
  // Account metadata (0.12)
  account_age: 0.07,
  zero_repos: 0.05,
  // Temporal cadence (0.28)
  temporal_burst: 0.14,
  dormancy_wakeup: 0.06,
  circadian_entropy: 0.08,
  coding_marathons: 0.05,
  push_burst: 0.05,
  // Workflow & PR/Branch automation (0.43 max when sparse signals fire)
  fork_to_pr_latency: 0.14,
  ai_branch_prefix: 0.07,
  self_closed_spam: 0.05,
  repo_spray: 0.09,
  watch_activity: 0.04,
  repository_creation: 0.04,
  // Collaboration & diversity (0.17)
  collaboration_depth: 0.11,
  event_diversity: 0.06,
  // Content (0.08)
  title_repetition: 0.08,
} as const

const AI_BRANCH_PATTERNS = [
  /^(claude|anthropic|codex|copilot|devin|cursor|aider|sweep|openhands|agent|bot)[/_-]/i,
  /^ai[/_-](fix|feat|refactor|docs|patch|pr)/i,
  /^auto[/_-](fix|update|pr|docs)/i,
]

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

function toTimestamp(iso: string): number {
  return new Date(iso).getTime()
}

function isPullRequestOpened(event: GitHubEventRecord): boolean {
  return (
    event.type === 'PullRequestEvent' &&
    (!event.action || event.action === 'opened')
  )
}

function makeSignal(
  id: keyof typeof SIGNAL_WEIGHTS,
  name: string,
  category: SignalBreakdown['category'],
  score: number,
  rawMetric: number | string,
  unit: string,
  explanation: string,
  evidence: string[] = [],
): SignalBreakdown {
  const clamped = clampScore(score)
  const weight = SIGNAL_WEIGHTS[id]
  return {
    id,
    name,
    category,
    score: clamped,
    weight,
    weightedContribution: Number((clamped * weight).toFixed(2)),
    rawMetric,
    unit,
    explanation,
    evidence,
  }
}

/** 1. Account Age & Young Account Signal */
function scoreAccountAge(profile?: GitHubUserProfile): SignalBreakdown {
  if (!profile) {
    return makeSignal(
      'account_age',
      'Account Age',
      'account',
      0,
      'n/a',
      'days',
      'Account metadata not fetched; skipping age check.',
    )
  }

  const age = profile.accountAgeDays
  let score = 0
  if (age <= 7) score = 90
  else if (age <= 30) score = 70
  else if (age <= 90) score = 40
  else if (age <= 180) score = 15

  return makeSignal(
    'account_age',
    'Account Age',
    'account',
    score,
    age,
    'days old',
    score >= 40
      ? `Young GitHub account (${age} days old) exhibiting active PR/automation traffic.`
      : `Established account (${age} days old).`,
    score >= 40 ? [`Account created ${age} day(s) ago`] : [],
  )
}

/** 2. Zero Public Repos Signal */
function scoreZeroRepos(
  events: GitHubEventRecord[],
  profile?: GitHubUserProfile,
): SignalBreakdown {
  if (!profile) {
    return makeSignal(
      'zero_repos',
      'Owned Repositories',
      'account',
      0,
      'n/a',
      'public repos',
      'Account metadata not fetched; skipping owned repo check.',
    )
  }

  const prCount = events.filter(isPullRequestOpened).length
  let score = 0
  if (profile.publicRepos === 0 && prCount >= 2) score = 85
  else if (profile.publicRepos <= 1 && prCount >= 5) score = 50

  return makeSignal(
    'zero_repos',
    'Owned Repositories',
    'account',
    score,
    profile.publicRepos,
    'public repos',
    score >= 50
      ? `Account owns ${profile.publicRepos} public repos while opening ${prCount} external PRs.`
      : `Account owns ${profile.publicRepos} public repo(s).`,
    score >= 50
      ? [`${profile.publicRepos} owned repos vs ${prCount} opened PRs`]
      : [],
  )
}

/** 3. Temporal Velocity & Burstiness */
function scoreTemporalBurst(events: GitHubEventRecord[]): SignalBreakdown {
  const prs = events
    .filter(isPullRequestOpened)
    .sort((a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt))

  if (prs.length < 2) {
    return makeSignal(
      'temporal_burst',
      'PR Velocity & Burstiness',
      'temporal',
      0,
      prs.length,
      'PRs',
      'Fewer than 2 opened PRs in window; cannot measure inter-PR burst.',
    )
  }

  const intervalsSec: number[] = []
  let subTwoMinBursts = 0
  let subTenMinBursts = 0
  const evidence: string[] = []

  for (let i = 1; i < prs.length; i++) {
    const deltaSec =
      (toTimestamp(prs[i].createdAt) - toTimestamp(prs[i - 1].createdAt)) / 1000
    intervalsSec.push(deltaSec)
    if (deltaSec <= 120) {
      subTwoMinBursts++
      if (evidence.length < 3) {
        evidence.push(
          `Opened PRs in ${prs[i - 1].repo} and ${prs[i].repo} within ${Math.round(deltaSec)}s`,
        )
      }
    }
    if (deltaSec <= 600) subTenMinBursts++
  }

  const sorted = [...intervalsSec].sort((a, b) => a - b)
  const medianSec = sorted[Math.floor(sorted.length / 2)]
  const minSec = sorted[0]

  let score = 0
  if (minSec <= 30) score += 35
  else if (minSec <= 120) score += 22
  else if (minSec <= 300) score += 10

  if (medianSec <= 120) score += 45
  else if (medianSec <= 600) score += 28
  else if (medianSec <= 1800) score += 12

  score +=
    (subTwoMinBursts / intervalsSec.length) * 20 +
    (subTenMinBursts / intervalsSec.length) * 10

  return makeSignal(
    'temporal_burst',
    'PR Velocity & Burstiness',
    'temporal',
    score,
    Math.round(medianSec),
    'median sec between PRs',
    score >= 60
      ? `High burstiness: ${subTwoMinBursts} PR pairs opened within 2 minutes (median ${Math.round(medianSec)}s).`
      : `Normal PR pacing (median ${Math.round(medianSec)}s between PRs).`,
    evidence,
  )
}

/** 4. Dormancy Wake-Up Signal */
function scoreDormancyWakeup(events: GitHubEventRecord[]): SignalBreakdown {
  if (events.length < 10) {
    return makeSignal(
      'dormancy_wakeup',
      'Dormancy Wake-Up',
      'temporal',
      0,
      0,
      'max gap days',
      'Need at least 10 events to detect post-dormancy spikes.',
    )
  }

  const sorted = [...events].sort(
    (a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt),
  )

  let maxGapDays = 0
  let maxGapIndex = 0
  for (let i = 1; i < sorted.length; i++) {
    const gapDays =
      (toTimestamp(sorted[i].createdAt) - toTimestamp(sorted[i - 1].createdAt)) /
      86_400_000
    if (gapDays > maxGapDays) {
      maxGapDays = gapDays
      maxGapIndex = i
    }
  }

  const postGapEvents = sorted.length - maxGapIndex
  let score = 0
  if (maxGapDays >= 30 && postGapEvents >= 8) {
    const spanHours = Math.max(
      1,
      (toTimestamp(sorted[sorted.length - 1].createdAt) -
        toTimestamp(sorted[maxGapIndex].createdAt)) /
        3_600_000,
    )
    const ratePerHour = postGapEvents / spanHours
    if (ratePerHour >= 3) score = 85
    else if (ratePerHour >= 1) score = 55
  }

  return makeSignal(
    'dormancy_wakeup',
    'Dormancy Wake-Up',
    'temporal',
    score,
    Math.round(maxGapDays),
    'max gap days',
    score >= 50
      ? `Sudden wake-up: ${postGapEvents} events triggered immediately after ${Math.round(maxGapDays)}d of dormancy.`
      : `No suspicious post-dormancy burst (max gap ${Math.round(maxGapDays)}d).`,
    score >= 50
      ? [`${postGapEvents} events after ${Math.round(maxGapDays)}-day gap`]
      : [],
  )
}

/** 5. Circadian Entropy */
function scoreCircadianEntropy(events: GitHubEventRecord[]): SignalBreakdown {
  if (events.length < 15) {
    return makeSignal(
      'circadian_entropy',
      '24h Circadian Uniformity',
      'temporal',
      0,
      0,
      'entropy (0-1)',
      'Need at least 15 events to evaluate 24-hour distribution.',
    )
  }

  const hourBuckets = new Array<number>(24).fill(0)
  for (const ev of events) {
    hourBuckets[new Date(ev.createdAt).getUTCHours()]++
  }

  let entropy = 0
  let activeHours = 0
  for (const count of hourBuckets) {
    if (count > 0) {
      activeHours++
      const p = count / events.length
      entropy -= p * Math.log2(p)
    }
  }

  const normalized = entropy / Math.log2(24)
  let score = 0
  if (activeHours >= 18 && normalized >= 0.85) {
    score = ((normalized - 0.8) / 0.2) * 100
  } else if (activeHours >= 15 && normalized >= 0.8) {
    score = ((normalized - 0.75) / 0.25) * 60
  }

  return makeSignal(
    'circadian_entropy',
    '24h Circadian Uniformity',
    'temporal',
    score,
    Number(normalized.toFixed(2)),
    'entropy (0-1)',
    score >= 50
      ? `Activity spread across ${activeHours}/24 UTC hours (entropy ${normalized.toFixed(2)}), suggesting continuous scheduling.`
      : `Natural circadian clustering across ${activeHours}/24 UTC hours.`,
    score >= 50
      ? [`Active in ${activeHours} distinct UTC hours across ${events.length} events`]
      : [],
  )
}

/** 6. Fork-to-PR Pipeline Speed */
function scoreForkToPrLatency(events: GitHubEventRecord[]): SignalBreakdown {
  const sorted = [...events].sort(
    (a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt),
  )

  const forkByRepo = new Map<string, number>()
  const fastLatenciesSec: number[] = []
  const evidence: string[] = []

  for (const ev of sorted) {
    const ts = toTimestamp(ev.createdAt)
    if (ev.type === 'ForkEvent') {
      forkByRepo.set(ev.repo, ts)
    } else if (isPullRequestOpened(ev)) {
      const forkTs = forkByRepo.get(ev.repo)
      if (forkTs !== undefined) {
        const deltaSec = (ts - forkTs) / 1000
        if (deltaSec >= 0 && deltaSec <= 1800) {
          fastLatenciesSec.push(deltaSec)
          if (deltaSec <= 180 && evidence.length < 3) {
            evidence.push(`Forked and opened PR in ${ev.repo} in ${Math.round(deltaSec)}s`)
          }
        }
      }
    }
  }

  const prCount = sorted.filter(isPullRequestOpened).length
  if (fastLatenciesSec.length === 0 || prCount === 0) {
    return makeSignal(
      'fork_to_pr_latency',
      'Fork-to-PR Pipeline Speed',
      'workflow',
      0,
      0,
      'chains <= 5m',
      'No rapid fork-to-PR mechanical chains detected.',
    )
  }

  const ultraFast = fastLatenciesSec.filter((s) => s <= 90).length
  const fast = fastLatenciesSec.filter((s) => s <= 300).length
  const score =
    ultraFast * 28 + (fast - ultraFast) * 14 + (fast / Math.max(1, prCount)) * 35

  return makeSignal(
    'fork_to_pr_latency',
    'Fork-to-PR Pipeline Speed',
    'workflow',
    score,
    fast,
    'chains <= 5m',
    score >= 50
      ? `${fast} PRs opened within 5 minutes of forking (${ultraFast} within 90s).`
      : `${fast} fork-to-PR sequence(s) observed within 5 minutes.`,
    evidence,
  )
}

/** 7. AI Agent Branch Prefix Detector */
function scoreAiBranchPrefix(events: GitHubEventRecord[]): SignalBreakdown {
  const branches = events
    .filter((e) => e.type === 'CreateEvent' && e.refType === 'branch' && e.ref)
    .map((e) => e.ref!)

  if (branches.length === 0) {
    return makeSignal(
      'ai_branch_prefix',
      'AI Branch Prefixes',
      'workflow',
      0,
      0,
      'matching branches',
      'No branch creation events with AI-agent prefixes.',
    )
  }

  const matched = branches.filter((b) =>
    AI_BRANCH_PATTERNS.some((re) => re.test(b)),
  )
  const ratio = matched.length / branches.length
  const score = matched.length > 0 ? Math.min(100, ratio * 90 + matched.length * 10) : 0

  return makeSignal(
    'ai_branch_prefix',
    'AI Branch Prefixes',
    'workflow',
    score,
    matched.length,
    'matching branches',
    matched.length > 0
      ? `${matched.length}/${branches.length} created branches use known AI/agent prefixes.`
      : 'Standard human branch naming.',
    matched.slice(0, 3).map((b) => `Branch created: ${b}`),
  )
}

/** 8. Self-Closed PR Spam */
function scoreSelfClosedSpam(events: GitHubEventRecord[]): SignalBreakdown {
  const opened = events.filter(isPullRequestOpened)
  const closed = events.filter(
    (e) => e.type === 'PullRequestEvent' && e.action === 'closed' && !e.merged,
  )

  if (opened.length < 3 || closed.length === 0) {
    return makeSignal(
      'self_closed_spam',
      'Unmerged / Self-Closed PRs',
      'workflow',
      0,
      closed.length,
      'closed PRs',
      'No high-volume unmerged PR churn detected.',
    )
  }

  const ratio = closed.length / opened.length
  const score = closed.length >= 3 && ratio >= 0.5 ? ratio * 90 : 0

  return makeSignal(
    'self_closed_spam',
    'Unmerged / Self-Closed PRs',
    'workflow',
    score,
    `${closed.length}/${opened.length}`,
    'closed / opened',
    score >= 45
      ? `High unmerged close ratio: ${closed.length} closed vs ${opened.length} opened PRs.`
      : 'Normal PR open/close ratio.',
    score >= 45 ? [`${closed.length} unmerged PR closures observed`] : [],
  )
}

/** 9. Repo Spray & Drive-By Ratio */
function scoreRepoSpray(events: GitHubEventRecord[]): SignalBreakdown {
  const prs = events.filter(isPullRequestOpened)
  if (prs.length < 3) {
    return makeSignal(
      'repo_spray',
      'Multi-Repo Spray Ratio',
      'workflow',
      0,
      prs.length,
      'unique PR repos',
      'Fewer than 3 opened PRs; insufficient for repo-spray analysis.',
    )
  }

  const prRepos = new Set(prs.map((p) => p.repo))
  const engagedRepos = new Set(
    events
      .filter(
        (e) =>
          e.type === 'IssueCommentEvent' ||
          e.type === 'PullRequestReviewEvent' ||
          e.type === 'PushEvent',
      )
      .map((e) => e.repo),
  )

  let driveByCount = 0
  for (const repo of prRepos) {
    if (!engagedRepos.has(repo)) driveByCount++
  }

  const uniqueRatio = prRepos.size / prs.length
  const driveByRatio = driveByCount / prRepos.size

  let score = 0
  if (prRepos.size >= 5) score = uniqueRatio * 55 + driveByRatio * 45
  else if (prRepos.size >= 3 && driveByRatio >= 0.8) {
    score = uniqueRatio * 35 + driveByRatio * 30
  }

  return makeSignal(
    'repo_spray',
    'Multi-Repo Spray Ratio',
    'workflow',
    score,
    `${prRepos.size}/${prs.length}`,
    'unique repos / PRs',
    score >= 55
      ? `Opened ${prs.length} PRs across ${prRepos.size} distinct repos (${driveByCount} without prior review/push engagement).`
      : `Focused contributions across ${prRepos.size} repo(s).`,
    score >= 55
      ? [`${driveByCount} of ${prRepos.size} PR repositories have zero prior engagement`]
      : [],
  )
}

/** 10. Collaboration Depth */
function scoreCollaborationDepth(events: GitHubEventRecord[]): SignalBreakdown {
  const prs = events.filter(isPullRequestOpened)
  if (prs.length < 3) {
    return makeSignal(
      'collaboration_depth',
      'Collaboration Deficit',
      'collaboration',
      0,
      0,
      'discussions per PR',
      'Fewer than 3 opened PRs; collaboration deficit not penalized.',
    )
  }

  const collabEvents = events.filter(
    (e) =>
      e.type === 'IssueCommentEvent' ||
      e.type === 'PullRequestReviewEvent' ||
      e.type === 'PullRequestReviewCommentEvent',
  ).length

  const ratio = collabEvents / prs.length
  let score = 0
  if (collabEvents === 0 && prs.length >= 5) score = 95
  else if (ratio < 0.15) score = 75
  else if (ratio < 0.4) score = 45
  else if (ratio < 0.8) score = 18

  return makeSignal(
    'collaboration_depth',
    'Collaboration Deficit',
    'collaboration',
    score,
    Number(ratio.toFixed(2)),
    'discussions per PR',
    score >= 50
      ? `Low human engagement: ${collabEvents} review/issue comments across ${prs.length} PRs.`
      : `Healthy collaboration: ${collabEvents} comments/reviews across ${prs.length} PRs.`,
    score >= 50 ? [`Only ${collabEvents} discussion events vs ${prs.length} PRs`] : [],
  )
}

/** 11. Event Type Diversity */
function scoreEventDiversity(events: GitHubEventRecord[]): SignalBreakdown {
  if (events.length < 10) {
    return makeSignal(
      'event_diversity',
      'Event Type Diversity',
      'collaboration',
      0,
      events.length,
      'distinct event types',
      'Need at least 10 events to evaluate event diversity.',
    )
  }

  const types = new Set(events.map((e) => e.type))
  let score = 0
  if (types.size === 1) score = 90
  else if (types.size === 2 && events.length >= 15) score = 55

  return makeSignal(
    'event_diversity',
    'Event Type Diversity',
    'collaboration',
    score,
    types.size,
    'distinct event types',
    score >= 50
      ? `Narrow activity profile: only ${types.size} event type(s) across ${events.length} events.`
      : `Diverse GitHub activity across ${types.size} event types.`,
    score >= 50 ? [`Only observed: ${[...types].join(', ')}`] : [],
  )
}

/** 12. PR Title & Template Repetition */
function tokenizeTitle(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2),
  )
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let intersection = 0
  for (const item of a) {
    if (b.has(item)) intersection++
  }
  return intersection / (a.size + b.size - intersection)
}

function scoreTitleRepetition(events: GitHubEventRecord[]): SignalBreakdown {
  const titles = events
    .filter(isPullRequestOpened)
    .map((e) => e.prTitle?.trim())
    .filter((t): t is string => Boolean(t))

  if (titles.length < 3) {
    return makeSignal(
      'title_repetition',
      'Templated PR Repetition',
      'content',
      0,
      0,
      'title similarity (0-1)',
      'Fewer than 3 PR titles available to evaluate templating.',
    )
  }

  const tokenSets = titles.map(tokenizeTitle)
  let totalSim = 0
  let pairs = 0
  let highSimPairs = 0

  for (let i = 0; i < tokenSets.length; i++) {
    for (let j = i + 1; j < tokenSets.length; j++) {
      const sim = jaccard(tokenSets[i], tokenSets[j])
      totalSim += sim
      pairs++
      if (sim >= 0.55) highSimPairs++
    }
  }

  const avgSim = pairs > 0 ? totalSim / pairs : 0
  const highSimRatio = pairs > 0 ? highSimPairs / pairs : 0
  const score = avgSim * 75 + highSimRatio * 65

  return makeSignal(
    'title_repetition',
    'Templated PR Repetition',
    'content',
    score,
    Number(avgSim.toFixed(2)),
    'title similarity (0-1)',
    score >= 50
      ? `High PR title repetition (${highSimPairs} similar pairs; avg similarity ${avgSim.toFixed(2)}).`
      : `Varied PR titles (avg similarity ${avgSim.toFixed(2)}).`,
    score >= 50
      ? [`${highSimPairs} of ${pairs} PR title pairs share >=55% token overlap`]
      : [],
  )
}

/** 13. Watch / Star Burst Activity */
function scoreWatchActivity(events: GitHubEventRecord[]): SignalBreakdown {
  if (events.length < 8) {
    return makeSignal(
      'watch_activity',
      'Watch / Star Burst Activity',
      'workflow',
      0,
      0,
      'watch events',
      'Need at least 8 events to evaluate watch-farming bursts.',
    )
  }

  const watches = events
    .filter((e) => e.type === 'WatchEvent')
    .sort((a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt))

  if (watches.length < 5) {
    return makeSignal(
      'watch_activity',
      'Watch / Star Burst Activity',
      'workflow',
      0,
      watches.length,
      'watch events',
      'Normal star/watch activity.',
    )
  }

  const ratio = watches.length / events.length
  let fastPairs = 0
  for (let i = 1; i < watches.length; i++) {
    const deltaSec =
      (toTimestamp(watches[i].createdAt) - toTimestamp(watches[i - 1].createdAt)) / 1000
    if (deltaSec <= 20) fastPairs++
  }

  const score = ratio * 65 + (fastPairs / Math.max(1, watches.length - 1)) * 35
  return makeSignal(
    'watch_activity',
    'Watch / Star Burst Activity',
    'workflow',
    score,
    watches.length,
    'watch events',
    score >= 50
      ? `Star-farming pattern: ${watches.length}/${events.length} events are WatchEvent (${fastPairs} rapid pairs <=20s).`
      : `Normal watch ratio (${watches.length}/${events.length} events).`,
    score >= 50 ? [`${watches.length} WatchEvents with ${fastPairs} rapid <=20s pairs`] : [],
  )
}

/** 14. Rapid Repository Creation */
function scoreRepositoryCreation(events: GitHubEventRecord[]): SignalBreakdown {
  const repoCreates = events
    .filter((e) => e.type === 'CreateEvent' && e.refType === 'repository')
    .sort((a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt))

  if (repoCreates.length < 3) {
    return makeSignal(
      'repository_creation',
      'Rapid Repository Creation',
      'workflow',
      0,
      repoCreates.length,
      'created repos',
      'Fewer than 3 repository creations in window.',
    )
  }

  let fastCreates = 0
  for (let i = 1; i < repoCreates.length; i++) {
    const deltaSec =
      (toTimestamp(repoCreates[i].createdAt) - toTimestamp(repoCreates[i - 1].createdAt)) /
      1000
    if (deltaSec <= 120) fastCreates++
  }

  const pushCount = events.filter((e) => e.type === 'PushEvent').length
  const emptyRatio = pushCount === 0 ? 1 : Math.max(0, 1 - pushCount / repoCreates.length)
  const score =
    (fastCreates / Math.max(1, repoCreates.length - 1)) * 65 + emptyRatio * 35

  return makeSignal(
    'repository_creation',
    'Rapid Repository Creation',
    'workflow',
    score,
    repoCreates.length,
    'created repos',
    score >= 50
      ? `Automated repo-creation burst: ${repoCreates.length} repos created (${fastCreates} within 2m).`
      : `${repoCreates.length} repositories created at normal pace.`,
    score >= 50 ? [`${repoCreates.length} repository CreateEvents (${fastCreates} <=120s apart)`] : [],
  )
}

/** 15. Coding Marathons (Continuous Non-Human Sessions) */
function scoreCodingMarathons(events: GitHubEventRecord[]): SignalBreakdown {
  if (events.length < 10) {
    return makeSignal(
      'coding_marathons',
      'Continuous Coding Marathons',
      'temporal',
      0,
      0,
      'max session hours',
      'Need at least 10 events to evaluate continuous session duration.',
    )
  }

  const sorted = [...events].sort(
    (a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt),
  )

  const maxGapMs = 45 * 60 * 1000
  let sessionStart = toTimestamp(sorted[0].createdAt)
  let prev = sessionStart
  let sessionEvents = 1
  let maxHours = 0
  let maxSessionEvents = 0

  for (let i = 1; i < sorted.length; i++) {
    const ts = toTimestamp(sorted[i].createdAt)
    if (ts - prev <= maxGapMs) {
      sessionEvents++
      const hours = (ts - sessionStart) / 3_600_000
      if (hours > maxHours) {
        maxHours = hours
        maxSessionEvents = sessionEvents
      }
    } else {
      sessionStart = ts
      sessionEvents = 1
    }
    prev = ts
  }

  let score = 0
  if (maxHours >= 14 && maxSessionEvents >= 12) score = 90
  else if (maxHours >= 10 && maxSessionEvents >= 10) score = 65
  else if (maxHours >= 8 && maxSessionEvents >= 10) score = 35

  return makeSignal(
    'coding_marathons',
    'Continuous Coding Marathons',
    'temporal',
    score,
    Number(maxHours.toFixed(1)),
    'max session hours',
    score >= 50
      ? `Sustained ${maxHours.toFixed(1)}h continuous session (${maxSessionEvents} events with no >45m rest gap).`
      : `Normal session span (max ${maxHours.toFixed(1)}h continuous).`,
    score >= 50
      ? [`${maxSessionEvents} events over ${maxHours.toFixed(1)}h without >45m break`]
      : [],
  )
}

/** 16. Push Burst (Rapid-Fire PushEvent Clusters) */
function scorePushBurst(events: GitHubEventRecord[]): SignalBreakdown {
  const pushes = events
    .filter((e) => e.type === 'PushEvent')
    .sort((a, b) => toTimestamp(a.createdAt) - toTimestamp(b.createdAt))

  if (pushes.length < 4) {
    return makeSignal(
      'push_burst',
      'Push Burst Velocity',
      'temporal',
      0,
      pushes.length,
      'push events',
      'Fewer than 4 PushEvents in window; normal push activity.',
    )
  }

  let sub30sPairs = 0
  let totalPairs = 0
  const burstRepos = new Set<string>()
  const evidence: string[] = []

  for (let i = 1; i < pushes.length; i++) {
    const deltaSec =
      (toTimestamp(pushes[i].createdAt) - toTimestamp(pushes[i - 1].createdAt)) / 1000
    totalPairs++
    if (deltaSec <= 30) {
      sub30sPairs++
      burstRepos.add(pushes[i].repo)
      if (evidence.length < 3) {
        evidence.push(
          `Consecutive PushEvents in ${pushes[i - 1].repo} / ${pushes[i].repo} within ${Math.round(deltaSec)}s`,
        )
      }
    }
  }

  const ratio = totalPairs > 0 ? sub30sPairs / totalPairs : 0
  const repoBonus = burstRepos.size >= 3 ? 25 : burstRepos.size >= 2 ? 12 : 0
  const score = sub30sPairs >= 3 ? ratio * 75 + repoBonus : 0

  return makeSignal(
    'push_burst',
    'Push Burst Velocity',
    'temporal',
    score,
    sub30sPairs,
    'pairs <= 30s',
    score >= 45
      ? `Rapid push burst: ${sub30sPairs}/${totalPairs} consecutive PushEvents within 30s across ${burstRepos.size} repo(s).`
      : `Normal push spacing (${sub30sPairs} pairs <=30s).`,
    score >= 45 ? evidence : [],
  )
}

export function computeSignals(
  events: GitHubEventRecord[],
  profile?: GitHubUserProfile,
): {
  signals: SignalBreakdown[]
  compositeScore: number
} {
  const signals: SignalBreakdown[] = [
    scoreAccountAge(profile),
    scoreZeroRepos(events, profile),
    scoreTemporalBurst(events),
    scoreDormancyWakeup(events),
    scoreCircadianEntropy(events),
    scoreCodingMarathons(events),
    scorePushBurst(events),
    scoreForkToPrLatency(events),
    scoreAiBranchPrefix(events),
    scoreSelfClosedSpam(events),
    scoreRepoSpray(events),
    scoreWatchActivity(events),
    scoreRepositoryCreation(events),
    scoreCollaborationDepth(events),
    scoreEventDiversity(events),
    scoreTitleRepetition(events),
  ]

  // Normalize across active weight:
  // - Skip account signals when profile wasn't passed
  // - Skip specialized activity-burst signals (watch_activity, repository_creation) when score === 0 so they don't dilute PR-spray bots
  const SPARSE_SIGNALS = new Set([
    'watch_activity',
    'repository_creation',
    'coding_marathons',
    'push_burst',
  ])
  const activeWeight = signals
    .filter((s) => {
      if (!profile && s.category === 'account') return false
      if (SPARSE_SIGNALS.has(s.id) && s.score === 0) return false
      return true
    })
    .reduce((sum, s) => sum + s.weight, 0)

  const rawSum = signals.reduce((sum, s) => sum + s.weightedContribution, 0)
  const compositeScore = clampScore(activeWeight > 0 ? rawSum / activeWeight : rawSum)

  return { signals, compositeScore }
}
