export * from './types.js'
export * from './contracts/index.js'
export {
  IdempotencyGuard,
  sanitizeUntrustedText,
  verifyWebhookSignature,
  withDeadline,
} from './security/boundaries.js'
export {
  DETECTOR_VERSION,
  ENGINE_VERSION,
  runIntelligenceScan,
} from './orchestrator.js'
export {
  AGENT_REGISTRY,
  AGENT_REGISTRY_VERSION,
  matchAgentAttribution,
} from './registry/agent-registry.js'
export type {
  AgentAttributionMatch,
  AgentRegistryEntry,
  AttributionTier,
  VerificationStatus,
} from './registry/agent-registry.js'
export { analyzeCodeChanges } from './code-analyzer.js'
export type { ChangedFileInput, CodeAnalysisResult } from './code-analyzer.js'
export { DefaultPolicyEngine } from './policy.js'
export {
  formatReportAsCsv,
  formatReportAsJson,
  formatReportAsSarif,
} from './reporters.js'
export { computeSignals } from './signals.js'
export {
  buildRepoShiftTimeline,
  classifyScore,
  detectContributorShift,
} from './shift.js'
export {
  analyzeEvents,
  analyzeUser,
  scanRepository,
} from './analyzer.js'
export {
  createGitHubClient,
  fetchRepoPullRequests,
  fetchUserPublicEvents,
  fetchUserProfile,
} from './github.js'
export { analyzePrText, stripTemplateBoilerplate } from './text-analyzer.js'
export {
  HONEYPOT_RESULT_MARKER,
  createHoneypotChallenge,
  extractHoneypotToken,
  hasHoneypotToken,
} from './honeypot.js'
export { DEFAULT_LENS_CONFIG, parseLensConfig } from './config.js'
