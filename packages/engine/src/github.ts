import { Octokit } from 'octokit'
import type { GitHubEventRecord, GitHubUserProfile } from './types.js'

export function createGitHubClient(token?: string): Octokit {
  return new Octokit({
    auth: token || process.env.GITHUB_TOKEN || undefined,
    userAgent: 'eozkahq-lens/0.1.0',
  })
}

export async function fetchUserProfile(
  octokit: Octokit,
  username: string,
): Promise<GitHubUserProfile> {
  const cleanUser = username.replace(/^@/, '').trim()
  const res = await octokit.rest.users.getByUsername({ username: cleanUser })
  const createdMs = new Date(res.data.created_at).getTime()
  const accountAgeDays = Math.max(
    0,
    Math.floor((Date.now() - createdMs) / 86_400_000),
  )

  return {
    login: res.data.login,
    createdAt: res.data.created_at,
    publicRepos: res.data.public_repos,
    followers: res.data.followers,
    type: (res.data.type as GitHubUserProfile['type']) ?? 'User',
    accountAgeDays,
  }
}

export async function fetchUserPublicEvents(
  octokit: Octokit,
  username: string,
  maxPages = 3,
): Promise<GitHubEventRecord[]> {
  const cleanUser = username.replace(/^@/, '').trim()
  const records: GitHubEventRecord[] = []

  for (let page = 1; page <= maxPages; page++) {
    const res = await octokit.rest.activity.listPublicEventsForUser({
      username: cleanUser,
      per_page: 100,
      page,
    })

    if (res.data.length === 0) break

    for (const ev of res.data) {
      const payload = ev.payload as {
        action?: string
        ref_type?: string
        ref?: string
        size?: number
        pull_request?: { title?: string; number?: number; merged?: boolean }
      }

      records.push({
        id: ev.id,
        type: ev.type ?? 'UnknownEvent',
        createdAt: ev.created_at ?? new Date().toISOString(),
        repo: ev.repo?.name ?? 'unknown/unknown',
        action: payload?.action,
        prTitle: payload?.pull_request?.title,
        prNumber: payload?.pull_request?.number,
        refType: payload?.ref_type,
        ref: payload?.ref,
        merged: payload?.pull_request?.merged,
        pushSize: payload?.size,
      })
    }

    if (res.data.length < 100) break
  }

  return records
}

export interface RawRepoPullRequest {
  number: number
  title: string
  url: string
  state: 'open' | 'closed' | 'merged'
  createdAt: string
  authorLogin: string
  authorAvatarUrl?: string
}

export async function fetchRepoPullRequests(
  octokit: Octokit,
  owner: string,
  repo: string,
  options: { maxPrs?: number; state?: 'open' | 'closed' | 'all' } = {},
): Promise<RawRepoPullRequest[]> {
  const maxPrs = Math.min(100, Math.max(1, options.maxPrs ?? 30))
  const state = options.state ?? 'all'

  const res = await octokit.rest.pulls.list({
    owner,
    repo,
    state,
    sort: 'created',
    direction: 'desc',
    per_page: maxPrs,
  })

  return res.data.map((pr) => ({
    number: pr.number,
    title: pr.title,
    url: pr.html_url,
    state: pr.merged_at ? 'merged' : (pr.state as 'open' | 'closed'),
    createdAt: pr.created_at,
    authorLogin: pr.user?.login ?? 'ghost',
    authorAvatarUrl: pr.user?.avatar_url,
  }))
}
