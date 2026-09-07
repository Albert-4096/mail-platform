import { describe, it, expect } from "vitest";
import { lastForwardedFor } from "./route";

describe("lastForwardedFor", () => {
  it("returns unknown when the header is absent", () => {
    expect(lastForwardedFor(null)).toBe("unknown");
  });

  it("returns the single value when there is only one", () => {
    expect(lastForwardedFor("203.0.113.5")).toBe("203.0.113.5");
  });

  it("returns the LAST entry, not the first, when the client appended a spoofed prefix", () => {
    // NGINX Proxy Manager appends its own hop rather than replacing the header, so a
    // client-supplied "attacker-controlled" prefix can precede the real, trustworthy
    // last hop. Using the first entry would let a client evade per-IP rate limiting
    // by sending a different fake value on every request.
    expect(lastForwardedFor("198.51.100.1, 203.0.113.5")).toBe("203.0.113.5");
  });

  it("trims whitespace around entries", () => {
    expect(lastForwardedFor(" 198.51.100.1 ,  203.0.113.5 ")).toBe("203.0.113.5");
  });
});
