interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// Opportunistic eviction: sweep every expired bucket on each check rather than
// running a background timer (no lifecycle to manage in a serverless/edge
// context). Keeps this in-memory map from growing unbounded under sustained
// traffic from an unauthenticated endpoint (each distinct IP/account forms its
// own key).
function sweepExpired(now: number): void {
  for (const [key, bucket] of buckets) {
    if (now > bucket.resetAt) {
      buckets.delete(key);
    }
  }
}

export function checkRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  sweepExpired(now);

  const bucket = buckets.get(key);
  if (!bucket) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) {
    return false;
  }
  bucket.count += 1;
  return true;
}

export function _rateLimitMapSizeForTesting(): number {
  return buckets.size;
}

export function _resetRateLimitForTesting(): void {
  buckets.clear();
}
