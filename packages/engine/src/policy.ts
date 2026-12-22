import type {
  IntelligenceReport,
  PolicyDecision,
  PolicyEngine,
  PolicyMode,
} from './contracts/index.js'
import type { LensRepoConfig } from './types.js'
import { DEFAULT_LENS_CONFIG } from './config.js'

export class DefaultPolicyEngine implements PolicyEngine {
  private readonly config: LensRepoConfig

  constructor(config: LensRepoConfig = DEFAULT_LENS_CONFIG) {
    this.config = config
  }

  evaluate(report: IntelligenceReport): PolicyDecision {
    const modeMap: Record<LensRepoConfig['mode'], PolicyMode> = {
      silent: 'observe',
      labels: 'annotate',
      comment: 'report',
      full: this.config.autoClose ? 'enforce' : 'annotate',
    }
    const mode = modeMap[this.config.mode]
    const labelsToAdd: string[] = []
    const reasons: string[] = []

    if (mode !== 'observe') {
      if (report.classification === 'automation') {
        labelsToAdd.push(this.config.labels.automation)
        reasons.push('Account classified as automation')
      } else if (report.classification === 'mixed') {
        labelsToAdd.push(this.config.labels.mixed)
        reasons.push('Account classified as mixed')
      }
      if (report.shift?.detected) {
        labelsToAdd.push(this.config.labels.shiftAlert)
        reasons.push(`Behavioral shift ${report.shift.severity}`)
      }
    }

    const shouldComment =
      (this.config.mode === 'full' || this.config.mode === 'comment') &&
      (report.classification === 'automation' ||
        report.classification === 'mixed' ||
        Boolean(report.shift?.detected) ||
        (this.config.commentOnOrganic && report.classification === 'organic'))

    const shouldClose =
      this.config.autoClose &&
      this.config.autoCloseClassifications.includes(report.classification)

    return {
      mode,
      labelsToAdd,
      shouldComment,
      shouldClose,
      reasons,
    }
  }
}
