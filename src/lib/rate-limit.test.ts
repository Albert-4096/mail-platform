import { describe, it, expect } from "vitest";
import { checkRateLimit } from "./rate-limit";

describe("checkRateLimit", () => {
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
});
