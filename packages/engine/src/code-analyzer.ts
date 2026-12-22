import type { EvidenceItem } from './contracts/index.js'

export interface ChangedFileInput {
  filename: string
  additions: number
  deletions: number
  status?: 'added' | 'modified' | 'removed' | 'renamed'
}

export interface CodeAnalysisResult {
  codeRisk: number
  docsOnly: boolean
  testFileRatio: number
  totalFiles: number
  evidence: EvidenceItem[]
  summary: string
}

const DOC_FILE_RE = /(^|\/)(readme|changelog|contributing|license|docs\/)|\.md$/i
const TEST_FILE_RE = /(\.test\.|\.spec\.|__tests__|\/tests?\/)/i

/**
 * Deterministic static code-change & commit-metadata analyzer (never executes repo code).
 */
export function analyzeCodeChanges(input: {
  files: ChangedFileInput[]
  commitMessages?: string[]
}): CodeAnalysisResult {
  const { files, commitMessages = [] } = input
  const observedAt = new Date().toISOString()

  if (files.length === 0) {
    return {
      codeRisk: 0,
      docsOnly: false,
      testFileRatio: 0,
      totalFiles: 0,
      evidence: [],
      summary: 'No changed files provided for code analysis.',
    }
  }

  const docFiles = files.filter((f) => DOC_FILE_RE.test(f.filename))
  const testFiles = files.filter((f) => TEST_FILE_RE.test(f.filename))
  const docsOnly = docFiles.length === files.length
  const testFileRatio = Number((testFiles.length / files.length).toFixed(2))
  const totalChurn = files.reduce((s, f) => s + f.additions + f.deletions, 0)

  const evidence: EvidenceItem[] = []
  let risk = 0

  if (docsOnly && totalChurn <= 20) {
    risk += 35
    evidence.push({
      id: 'ev-code-micro-docs',
      detectorId: 'code:micro_docs_pr',
      category: 'code',
      severity: 'low',
      points: 35,
      confidence: 0.7,
      detail: `Micro docs-only PR (${files.length} file(s), ${totalChurn} lines changed) — common drive-by pattern.`,
      eventRefs: [],
      observedAt,
    })
  }

  if (files.length >= 25 && testFiles.length === 0) {
    risk += 40
    evidence.push({
      id: 'ev-code-wide-untested',
      detectorId: 'code:wide_untested_diff',
      category: 'code',
      severity: 'medium',
      points: 40,
      confidence: 0.75,
      detail: `Large diff touching ${files.length} files (${totalChurn} lines) with 0 test files modified.`,
      eventRefs: [],
      observedAt,
    })
  }

  // Commit message boilerplate / duplicate check
  if (commitMessages.length >= 3) {
    const unique = new Set(commitMessages.map((m) => m.trim().toLowerCase()))
    if (unique.size / commitMessages.length <= 0.5) {
      risk += 30
      evidence.push({
        id: 'ev-code-repeat-commits',
        detectorId: 'code:repeated_commit_messages',
        category: 'code',
        severity: 'medium',
        points: 30,
        confidence: 0.8,
        detail: `Repetitive commit messages (${unique.size} unique out of ${commitMessages.length} commits).`,
        eventRefs: [],
        observedAt,
      })
    }
  }

  const codeRisk = Math.max(0, Math.min(100, Math.round(risk)))
  return {
    codeRisk,
    docsOnly,
    testFileRatio,
    totalFiles: files.length,
    evidence,
    summary:
      evidence.length > 0
        ? `Code analysis flagged ${evidence.length} pattern(s) across ${files.length} file(s).`
        : `Normal code change distribution across ${files.length} file(s).`,
  }
}
