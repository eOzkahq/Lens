import type { TextAnalysisResult, TextSignalHit } from './types.js'

const AI_PHRASE_PATTERNS: Array<{ re: RegExp; label: string; weight: number }> = [
  { re: /\bthis pull request (implements|introduces|addresses|resolves|enhances)\b/i, label: 'Formulaic PR opener', weight: 18 },
  { re: /\bkey changes (include|made)\b/i, label: 'Boilerplate "Key changes" header', weight: 16 },
  { re: /\b(comprehensive|seamless|robust|streamlined|leverag(e|ing)|delv(e|ing)|ensuring)\b/gi, label: 'LLM buzzword density', weight: 14 },
  { re: /\b(summary of changes|walkthrough|test plan|checklist)\b/i, label: 'Templated AI section headings', weight: 14 },
  { re: /\bin summary,\b|\boverall,\b|\badditionally,\b/gi, label: 'Formulaic transition markers', weight: 12 },
]

/**
 * Strips a repository's PR template headings/checklists and prior lens comment blocks
 * so template boilerplate isn't misattributed to the PR author.
 */
export function stripTemplateBoilerplate(
  body: string,
  prTemplate?: string,
): string {
  let cleaned = body.replace(/<!--\s*lens-[\s\S]*?-->/g, '')
  if (prTemplate) {
    const templateLines = new Set(
      prTemplate
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 4),
    )
    cleaned = cleaned
      .split('\n')
      .filter((line) => !templateLines.has(line.trim()))
      .join('\n')
  }
  return cleaned.trim()
}

/**
 * Deterministic PR description text analyzer (replaces @unveil/interlinked).
 * Scores 0..100 where higher = stronger AI-generated PR description signal.
 */
export function analyzePrText(
  body: string,
  options: { prTemplate?: string } = {},
): TextAnalysisResult {
  const cleaned = stripTemplateBoilerplate(body, options.prTemplate)
  const words = cleaned.split(/\s+/).filter(Boolean)
  const wordCount = words.length

  if (wordCount < 15) {
    return {
      classification: 'insufficient-data',
      score: 0,
      confidence: 0.2,
      wordCount,
      signals: [],
      summary: 'PR description too short (<15 words after template stripping) to classify.',
    }
  }

  const hits: TextSignalHit[] = []
  let rawScore = 0

  for (const pat of AI_PHRASE_PATTERNS) {
    const matches = cleaned.match(pat.re)
    if (matches && matches.length > 0) {
      const hitScore = Math.min(35, pat.weight * Math.min(3, matches.length))
      rawScore += hitScore
      hits.push({
        id: pat.label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: pat.label,
        score: hitScore,
        evidence: `Matched ${matches.length}x (e.g. "${matches[0]}")`,
      })
    }
  }

  // Structural symmetry: heavy bulleted bold-prefix lists ("- **Feature**: ...")
  const boldBullets = (cleaned.match(/^\s*[-*]\s+\*\*[^*]+\*\*:/gm) ?? []).length
  if (boldBullets >= 4) {
    const s = Math.min(30, boldBullets * 5)
    rawScore += s
    hits.push({
      id: 'bold_bullet_symmetry',
      name: 'Bold-Prefix Bullet Symmetry',
      score: s,
      evidence: `${boldBullets} "- **Label**: ..." formatted bullets`,
    })
  }

  // Em-dash overuse
  const emDashes = (cleaned.match(/—/g) ?? []).length
  if (emDashes >= 3) {
    const s = Math.min(20, emDashes * 5)
    rawScore += s
    hits.push({
      id: 'em_dash_density',
      name: 'Em-Dash Density',
      score: s,
      evidence: `${emDashes} em-dash characters in PR body`,
    })
  }

  const score = Math.max(0, Math.min(100, Math.round(rawScore)))
  const classification =
    score >= 60 ? 'automation' : score >= 30 ? 'mixed' : 'organic'
  const confidence = Number(Math.min(0.95, 0.45 + wordCount / 250).toFixed(2))

  return {
    classification,
    score,
    confidence,
    wordCount,
    signals: hits,
    summary:
      hits.length > 0
        ? `Detected ${hits.length} automated-writing signal(s) across ${wordCount} words.`
        : `Natural PR description across ${wordCount} words.`,
  }
}
