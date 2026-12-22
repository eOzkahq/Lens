import type { IntelligenceReport } from './contracts/index.js'

export function formatReportAsJson(report: IntelligenceReport): string {
  return JSON.stringify(report, null, 2)
}

/**
 * Formats an IntelligenceReport as SARIF v2.1.0 for GitHub Code Scanning / CI ingestion.
 */
export function formatReportAsSarif(report: IntelligenceReport): string {
  const sarif = {
    $schema:
      'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'eozkahq/lens',
            version: report.version,
            informationUri: 'https://github.com/eozkahq/lens',
            rules: report.evidence.map((ev) => ({
              id: ev.detectorId,
              shortDescription: { text: ev.category },
              fullDescription: { text: ev.detail },
            })),
          },
        },
        results: report.evidence.map((ev) => ({
          ruleId: ev.detectorId,
          level:
            ev.severity === 'critical' || ev.severity === 'high'
              ? 'error'
              : ev.severity === 'medium'
                ? 'warning'
                : 'note',
          message: { text: ev.detail },
          properties: {
            points: ev.points,
            confidence: ev.confidence,
            classification: report.classification,
            agentAttribution: report.dimensions.agentAttribution,
          },
        })),
      },
    ],
  }
  return JSON.stringify(sarif, null, 2)
}

/**
 * Formats evidence items from an IntelligenceReport as RFC-4180 CSV.
 */
export function formatReportAsCsv(report: IntelligenceReport): string {
  const escape = (val: unknown): string => {
    const s = String(val ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }

  const header = [
    'reportId',
    'classification',
    'detectorId',
    'category',
    'severity',
    'points',
    'confidence',
    'detail',
    'observedAt',
  ].join(',')

  const rows = report.evidence.map((ev) =>
    [
      report.reportId,
      report.classification,
      ev.detectorId,
      ev.category,
      ev.severity,
      ev.points,
      ev.confidence,
      ev.detail,
      ev.observedAt,
    ]
      .map(escape)
      .join(','),
  )

  return [header, ...rows].join('\n')
}
