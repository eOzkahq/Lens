import type {
  AuthorAssociation,
  ClassificationLabel,
  LensMode,
  LensRepoConfig,
} from './types.js'

export const DEFAULT_LENS_CONFIG: LensRepoConfig = {
  version: 1,
  mode: 'full',
  allowedUsers: [],
  trustedAuthorAssociations: ['OWNER', 'MEMBER', 'COLLABORATOR'],
  autoClose: false,
  autoCloseClassifications: ['automation'],
  honeypot: false,
  commentOnOrganic: false,
  analyzeText: true,
  scan: {
    pullRequests: true,
    issues: false,
  },
  labels: {
    mixed: 'lens:mixed',
    automation: 'lens:automation',
    shiftAlert: 'lens:shift-alert',
  },
}

/**
 * Lightweight deterministic parser for `.github/lens.yml` (key-value + simple lists)
 * without requiring an external YAML parser dependency in the core engine.
 */
export function parseLensConfig(rawYaml?: string): LensRepoConfig {
  if (!rawYaml) return structuredClone(DEFAULT_LENS_CONFIG)

  const cfg: LensRepoConfig = structuredClone(DEFAULT_LENS_CONFIG)
  const lines = rawYaml.split('\n')
  let activeListKey: string | null = null

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trimEnd()
    if (!line.trim()) continue

    const listMatch = line.match(/^\s*-\s+(.+)$/)
    if (listMatch && activeListKey) {
      const val = listMatch[1].trim().replace(/^['"]|['"]$/g, '')
      if (activeListKey === 'allowed-users') cfg.allowedUsers.push(val.toLowerCase())
      if (activeListKey === 'trusted-author-associations') {
        cfg.trustedAuthorAssociations.push(val.toUpperCase() as AuthorAssociation)
      }
      if (activeListKey === 'auto-close-classifications') {
        cfg.autoCloseClassifications.push(val as ClassificationLabel)
      }
      continue
    }

    const kvMatch = line.match(/^([a-z0-9-]+)\s*:\s*(.*)$/i)
    if (!kvMatch) continue

    const key = kvMatch[1].toLowerCase()
    const val = kvMatch[2].trim().replace(/^['"]|['"]$/g, '')
    activeListKey = null

    if (!val) {
      activeListKey = key
      if (key === 'trusted-author-associations') cfg.trustedAuthorAssociations = []
      if (key === 'auto-close-classifications') cfg.autoCloseClassifications = []
      continue
    }

    if (key === 'mode' && ['full', 'labels', 'comment', 'silent'].includes(val)) {
      cfg.mode = val as LensMode
    } else if (key === 'auto-close') {
      cfg.autoClose = val === 'true'
    } else if (key === 'honeypot') {
      cfg.honeypot = val === 'true'
    } else if (key === 'comment-on-organic') {
      cfg.commentOnOrganic = val === 'true'
    } else if (key === 'analyze-text') {
      cfg.analyzeText = val === 'true'
    }
  }

  return cfg
}
