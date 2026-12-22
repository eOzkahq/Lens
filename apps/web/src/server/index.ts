import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import {
  DETECTOR_VERSION,
  IdempotencyGuard,
  analyzeEvents,
  analyzePrText,
  analyzeUser,
  extractHoneypotToken,
  hasHoneypotToken,
  scanRepository,
  verifyWebhookSignature,
} from '@eozkahq/lens-engine'
import type { GitHubEventRecord } from '@eozkahq/lens-engine'

const app = new Hono()
const webhookIdempotency = new IdempotencyGuard()

function buildDemoUser(kind: 'organic' | 'automation' | 'shifted') {
  const base = Date.parse('2026-11-10T10:00:00Z')
  const organic: GitHubEventRecord[] = Array.from({ length: 4 }, (_, i) => [
    {
      id: `o-p-${i}`,
      type: 'PushEvent',
      createdAt: new Date(base + i * 3 * 86_400_000).toISOString(),
      repo: 'eozkahq/kelvin',
    },
    {
      id: `o-pr-${i}`,
      type: 'PullRequestEvent',
      action: 'opened',
      createdAt: new Date(base + i * 3 * 86_400_000 + 3600_000).toISOString(),
      repo: 'eozkahq/kelvin',
      prTitle: ['Refactor token cache', 'Add rate-limit guard', 'Fix parser edge case', 'Update CI matrix'][i],
    },
    {
      id: `o-r-${i}`,
      type: 'PullRequestReviewEvent',
      createdAt: new Date(base + i * 3 * 86_400_000 + 7200_000).toISOString(),
      repo: 'eozkahq/kelvin',
    },
    {
      id: `o-c-${i}`,
      type: 'IssueCommentEvent',
      createdAt: new Date(base + i * 3 * 86_400_000 + 9000_000).toISOString(),
      repo: 'eozkahq/kelvin',
    },
  ]).flat()

  const botBase = Date.parse('2026-12-18T02:00:00Z')
  const automated: GitHubEventRecord[] = Array.from({ length: 8 }, (_, i) => [
    {
      id: `b-f-${i}`,
      type: 'ForkEvent',
      createdAt: new Date(botBase + i * 40_000).toISOString(),
      repo: `oss-target/project-${i}`,
    },
    {
      id: `b-pr-${i}`,
      type: 'PullRequestEvent',
      action: 'opened',
      createdAt: new Date(botBase + i * 40_000 + 18_000).toISOString(),
      repo: `oss-target/project-${i}`,
      prTitle: `Fix typo in README documentation section ${i}`,
    },
  ]).flat()

  if (kind === 'organic') return analyzeEvents('demo-human', organic)
  if (kind === 'automation') return analyzeEvents('demo-agent', automated)
  return analyzeEvents('demo-shifted-dev', [...organic, ...automated])
}

app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'eozkahq/lens', version: '0.1.0' })
})

app.get('/api/demo/:kind', (c) => {
  const kind = c.req.param('kind')
  if (kind !== 'organic' && kind !== 'automation' && kind !== 'shifted') {
    return c.json({ error: 'Invalid demo kind' }, 400)
  }
  return c.json(buildDemoUser(kind))
})

app.get('/api/user/:username', async (c) => {
  const username = c.req.param('username')
  const showEvents = c.req.query('show_events') === 'true'
  try {
    const result = await analyzeUser(username, {
      token: process.env.GITHUB_TOKEN,
      showEvents,
    })
    return c.json(result)
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status
    if (status === 404) return c.json({ error: 'GitHub user not found' }, 404)
    if (status === 403 || status === 429) {
      return c.json({ error: 'GitHub API rate limit reached. Set GITHUB_TOKEN.' }, 429)
    }
    return c.json({ error: 'Failed to analyze user' }, 500)
  }
})

app.get('/api/repo/:owner/:repo', async (c) => {
  const owner = c.req.param('owner')
  const repo = c.req.param('repo')
  const maxPrs = Number(c.req.query('max_prs') || 20)
  try {
    const result = await scanRepository(owner, repo, {
      token: process.env.GITHUB_TOKEN,
      maxPrs: Number.isFinite(maxPrs) ? maxPrs : 20,
    })
    return c.json(result)
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status
    if (status === 404) return c.json({ error: 'Repository not found' }, 404)
    if (status === 403 || status === 429) {
      return c.json({ error: 'GitHub API rate limit reached. Set GITHUB_TOKEN.' }, 429)
    }
    return c.json({ error: 'Failed to scan repository' }, 500)
  }
})

app.post('/api/text', async (c) => {
  const body = await c.req.json<{ text?: string; template?: string }>()
  if (typeof body.text !== 'string') {
    return c.json({ error: 'Missing text field' }, 400)
  }
  return c.json(analyzePrText(body.text, { prTemplate: body.template }))
})

app.post('/api/webhook/github', async (c) => {
  const rawBody = await c.req.text()
  const secret = process.env.GITHUB_WEBHOOK_SECRET
  if (secret && !verifyWebhookSignature(rawBody, c.req.header('x-hub-signature-256'), secret)) {
    return c.json({ error: 'Invalid webhook signature' }, 401)
  }

  const deliveryId = c.req.header('x-github-delivery')
  const event = c.req.header('x-github-event')
  const body = JSON.parse(rawBody) as {
    action?: string
    comment?: { body?: string; user?: { login?: string } }
    pull_request?: {
      number?: number
      body?: string
      head?: { sha?: string }
      user?: { login?: string }
    }
    repository?: { full_name?: string }
  }

  if (event === 'issue_comment' && body.action === 'created') {
    const commentBody = body.comment?.body ?? ''
    const token = extractHoneypotToken(commentBody)
    if (token && hasHoneypotToken(commentBody, token)) {
      return c.json({
        event,
        honeypotTriggered: true,
        user: body.comment?.user?.login,
      })
    }
    if (/@lensapp\s+scan/i.test(commentBody)) {
      return c.json({
        event,
        manualScanRequested: true,
        requestedBy: body.comment?.user?.login,
      })
    }
    return c.json({ ignored: true, event })
  }

  if (event === 'issues' && (body.action === 'opened' || body.action === 'edited')) {
    return c.json({
      event,
      action: body.action,
      textAnalysis: analyzePrText(body.pull_request?.body ?? ''),
    })
  }

  if (event === 'push') {
    return c.json({
      event,
      repository: body.repository?.full_name,
      acknowledged: true,
    })
  }

  const allowedPrActions = new Set(['opened', 'synchronize', 'edited', 'closed'])
  if (event !== 'pull_request' || !body.action || !allowedPrActions.has(body.action)) {
    return c.json({ ignored: true, event, action: body.action })
  }

  const composite =
    body.repository?.full_name && body.pull_request?.number && body.pull_request?.head?.sha
      ? {
          repository: body.repository.full_name,
          pullNumber: body.pull_request.number,
          headSha: body.pull_request.head.sha,
          analyzerVersion: DETECTOR_VERSION,
          configurationVersion: '1',
        }
      : undefined

  if (webhookIdempotency.isDuplicate(deliveryId, composite)) {
    return c.json({ deduplicated: true, deliveryId })
  }
  webhookIdempotency.record(deliveryId, composite)

  const login = body.pull_request?.user?.login
  if (!login) {
    return c.json({ error: 'Missing pull_request.user.login' }, 400)
  }

  const analysis = await analyzeUser(login, { token: process.env.GITHUB_TOKEN })
  const textAnalysis = analyzePrText(body.pull_request?.body ?? '')
  return c.json({
    repository: body.repository?.full_name,
    prNumber: body.pull_request?.number,
    action: body.action,
    classification: analysis.classification,
    score: analysis.score,
    shift: analysis.shift,
    textAnalysis,
  })
})

app.use('/*', serveStatic({ root: './dist/client' }))

const port = Number(process.env.PORT || 4321)
serve({ fetch: app.fetch, port }, () => {
  console.log(`eozkahq/lens server listening on http://localhost:${port}`)
})
