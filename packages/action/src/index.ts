import { appendFileSync, readFileSync } from 'node:fs'
import {
  analyzePrText,
  analyzeUser,
  createGitHubClient,
  createHoneypotChallenge,
} from '@eozkahq/lens-engine'

interface PullRequestEventPayload {
  action?: string
  pull_request?: {
    number: number
    body?: string | null
    author_association?: string
    user?: { login?: string }
  }
  repository?: {
    name: string
    owner: { login: string }
  }
}

function getInput(name: string, fallback = ''): string {
  const key = `INPUT_${name.replace(/ /g, '_').toUpperCase()}`
  return process.env[key]?.trim() || fallback
}

function setOutput(name: string, value: string): void {
  const outFile = process.env.GITHUB_OUTPUT
  if (outFile) {
    appendFileSync(outFile, `${name}=${value}\n`, 'utf8')
  }
}

async function run(): Promise<void> {
  const token = getInput('github-token', process.env.GITHUB_TOKEN ?? '')
  const mode = getInput('mode', 'full')
  const allowedUsers = new Set(
    getInput('allowed-users')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
  const trustedAssociations = new Set(
    getInput('trusted-author-associations', 'OWNER,MEMBER,COLLABORATOR')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  )
  const shouldAnalyzeText = getInput('analyze-text', 'true') === 'true'
  const enableHoneypot = getInput('honeypot', 'false') === 'true'
  const autoClose = getInput('auto-close', 'false') === 'true'

  const eventPath = process.env.GITHUB_EVENT_PATH
  if (!eventPath) {
    console.log('GITHUB_EVENT_PATH not set; skipping.')
    return
  }

  const payload = JSON.parse(readFileSync(eventPath, 'utf8')) as PullRequestEventPayload
  if (payload.action === 'reopened') {
    console.log('Skipping reopened PR to prevent auto-close loops.')
    return
  }

  const prNumber = payload.pull_request?.number
  const author = payload.pull_request?.user?.login
  const association = payload.pull_request?.author_association?.toUpperCase() ?? ''
  const owner = payload.repository?.owner?.login
  const repo = payload.repository?.name

  if (!prNumber || !author || !owner || !repo) {
    console.log('Not a pull_request event with author/repo metadata; skipping.')
    return
  }

  if (allowedUsers.has(author.toLowerCase()) || trustedAssociations.has(association)) {
    console.log(`Skipping trusted/allowed author @${author} (${association}).`)
    return
  }

  const analysis = await analyzeUser(author, { token })
  const textAnalysis = shouldAnalyzeText
    ? analyzePrText(payload.pull_request?.body ?? '')
    : null

  setOutput('classification', analysis.classification)
  setOutput('score', String(analysis.score))
  setOutput('shift-detected', String(analysis.shift.detected))
  setOutput('shift-severity', analysis.shift.severity)
  if (textAnalysis) {
    setOutput('text-classification', textAnalysis.classification)
    setOutput('text-score', String(textAnalysis.score))
  }

  if (mode === 'silent') return

  const octokit = createGitHubClient(token)

  if (mode === 'full' || mode === 'labels') {
    const labels = [`lens:${analysis.classification}`]
    if (analysis.shift.detected) labels.push(`lens:shift-${analysis.shift.severity}`)
    if (textAnalysis && textAnalysis.classification === 'automation') {
      labels.push('lens:automated-text')
    }
    await octokit.rest.issues.addLabels({
      owner,
      repo,
      issue_number: prNumber,
      labels,
    })
  }

  const shouldComment =
    (mode === 'full' || mode === 'comment') &&
    (analysis.classification === 'automation' ||
      analysis.classification === 'mixed' ||
      analysis.shift.detected ||
      enableHoneypot)

  if (shouldComment) {
    const rows = analysis.signals
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map(
        (s) =>
          `| ${s.name} | **${s.score}/100** | ${s.rawMetric} ${s.unit} | ${s.explanation} |`,
      )
      .join('\n')

    const parts = [
      `<!-- lens-bot -->`,
      `### eozkahq/lens Report for @${analysis.username}`,
      `- **Account:** \`${analysis.classification}\` (**${analysis.score}/100**, confidence ${Math.round(analysis.confidence * 100)}%)`,
      `- **Shift:** \`${analysis.shift.severity}\` — ${analysis.shift.summary}`,
    ]

    if (textAnalysis) {
      parts.push(
        `- **PR Text:** \`${textAnalysis.classification}\` (**${textAnalysis.score}/100**) — ${textAnalysis.summary}`,
      )
    }

    if (rows) {
      parts.push('', '| Signal | Score | Metric | Explanation |', '| --- | --- | --- | --- |', rows)
    }

    if (enableHoneypot) {
      parts.push('', createHoneypotChallenge().commentBlock)
    }

    await octokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: prNumber,
      body: parts.join('\n'),
    })
  }

  if (autoClose && analysis.classification === 'automation') {
    await octokit.rest.pulls.update({
      owner,
      repo,
      pull_number: prNumber,
      state: 'closed',
    })
  }
}

run().catch((err) => {
  console.error('Lens Action failed:', err)
  process.exit(1)
})
