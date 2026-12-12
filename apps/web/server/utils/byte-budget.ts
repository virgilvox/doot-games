/**
 * A per-key byte budget over a fixed window, for the anonymous ephemeral-blob route.
 * The request-count limit (rate-limit.ts) alone let one IP store 120 x 5 MB a minute;
 * this caps the BYTES. Sized for a venue where every phone shares one IP and offloads
 * a dense drawing in the same round. In memory, like the request limiter.
 */
export const BLOB_BUDGET_BYTES = 150 * 1024 * 1024
export const BLOB_BUDGET_WINDOW_MS = 5 * 60_000

interface Spend {
  bytes: number
  resetAt: number
}

export function createByteBudget(limit = BLOB_BUDGET_BYTES, windowMs = BLOB_BUDGET_WINDOW_MS) {
  const spends = new Map<string, Spend>()
  let lastSweep = 0
  /** Record `bytes` against `key`; true when that would go over the budget (and it
   *  is then NOT charged, so a refused upload doesn't eat the allowance). */
  return function overBudget(key: string, bytes: number, now = Date.now()): boolean {
    if (now - lastSweep > windowMs) {
      lastSweep = now
      for (const [k, s] of spends) if (s.resetAt <= now) spends.delete(k)
    }
    const s = spends.get(key)
    if (!s || s.resetAt <= now) {
      if (bytes > limit) return true
      spends.set(key, { bytes, resetAt: now + windowMs })
      return false
    }
    if (s.bytes + bytes > limit) return true
    s.bytes += bytes
    return false
  }
}

/** The shared budget the blob route charges. */
export const blobBytesOverBudget = createByteBudget()
