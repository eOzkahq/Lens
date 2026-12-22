import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Validates GitHub X-Hub-Signature-256 header using constant-time comparison.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!secret || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false
  }
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`
  const actualBuf = Buffer.from(signatureHeader, 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  return (
    actualBuf.length === expectedBuf.length &&
    timingSafeEqual(actualBuf, expectedBuf)
  )
}

export interface IdempotencyCompositeKey {
  repository: string
  pullNumber: number
  headSha: string
  analyzerVersion: string
  configurationVersion: string
}

/**
 * Two-level webhook idempotency guard:
 * 1) X-GitHub-Delivery UUID deduplication
 * 2) Semantic scan key (repo + pr + headSha + analyzerVersion + configVersion)
 */
export class IdempotencyGuard {
  private readonly deliveries = new Map<string, number>()
  private readonly compositeKeys = new Map<string, number>()
  private readonly ttlMs: number

  constructor(ttlMs = 24 * 60 * 60 * 1000) {
    this.ttlMs = ttlMs
  }

  private prune(map: Map<string, number>, now: number): void {
    for (const [key, expiresAt] of map.entries()) {
      if (expiresAt <= now) map.delete(key)
    }
  }

  private formatComposite(key: IdempotencyCompositeKey): string {
    return [
      key.repository.toLowerCase(),
      key.pullNumber,
      key.headSha,
      key.analyzerVersion,
      key.configurationVersion,
    ].join(':')
  }

  isDuplicate(
    deliveryId: string | undefined,
    composite?: IdempotencyCompositeKey,
  ): boolean {
    const now = Date.now()
    this.prune(this.deliveries, now)
    this.prune(this.compositeKeys, now)

    if (deliveryId && this.deliveries.has(deliveryId)) {
      return true
    }
    if (composite && this.compositeKeys.has(this.formatComposite(composite))) {
      return true
    }
    return false
  }

  record(
    deliveryId: string | undefined,
    composite?: IdempotencyCompositeKey,
  ): void {
    const expiresAt = Date.now() + this.ttlMs
    if (deliveryId) {
      this.deliveries.set(deliveryId, expiresAt)
    }
    if (composite) {
      this.compositeKeys.set(this.formatComposite(composite), expiresAt)
    }
  }
}

/**
 * Isolates untrusted PR/issue text by stripping ASCII control characters and
 * neutralizing hidden HTML/instruction-injection comments.
 */
export function sanitizeUntrustedText(input: string): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim()
}

/**
 * Executes an async analyzer step within a strict synchronous deadline.
 */
export async function withDeadline<T>(
  work: Promise<T>,
  timeoutMs: number,
): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  let timer: NodeJS.Timeout | undefined
  try {
    const timeoutPromise = new Promise<{ timedOut: true }>((resolve) => {
      timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs)
    })
    const resultPromise = work.then((value) => ({
      timedOut: false as const,
      value,
    }))
    return await Promise.race([resultPromise, timeoutPromise])
  } finally {
    if (timer) clearTimeout(timer)
  }
}
