import { describe, it, expect, vi, afterEach } from "vitest";
import { checkRateLimit, _rateLimitMapSizeForTesting, _resetRateLimitForTesting } from "./rate-limit";

describe("checkRateLimit", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows requests under the limit", () => {
    expect(checkRateLimit("test-key-1", 3, 60_000)).toBe(true);
    expect(checkRateLimit("test-key-1", 3, 60_000)).toBe(true);
    expect(checkRateLimit("test-key-1", 3, 60_000)).toBe(true);
  });

  it("rejects requests over the limit within the window", () => {
    checkRateLimit("test-key-2", 2, 60_000);
    checkRateLimit("test-key-2", 2, 60_000);
    expect(checkRateLimit("test-key-2", 2, 60_000)).toBe(false);
  });

  it("evicts expired entries on subsequent checks instead of growing the map unboundedly", () => {
    _resetRateLimitForTesting();
    vi.useFakeTimers();
    checkRateLimit("evict-key-a", 3, 1000);
    checkRateLimit("evict-key-b", 3, 1000);
    expect(_rateLimitMapSizeForTesting()).toBeGreaterThanOrEqual(2);

    vi.advanceTimersByTime(2000); // past the window for both keys above
    checkRateLimit("evict-key-c", 3, 1000); // triggers a sweep as a side effect

    // Only the freshly-created key should remain — the two expired ones were swept.
    expect(_rateLimitMapSizeForTesting()).toBe(1);
  });
});
