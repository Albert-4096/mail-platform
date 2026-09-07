import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

describe("security headers middleware", () => {
  it("sets the full header set on every response", () => {
    const req = new NextRequest("https://localhost:3443/mail");
    const res = middleware(req);
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(res.headers.get("Strict-Transport-Security")).toContain("max-age=31536000");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("does not use unsafe-inline or unsafe-eval in script-src", () => {
    const req = new NextRequest("https://localhost:3443/mail");
    const res = middleware(req);
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    const scriptSrcMatch = csp.match(/script-src[^;]*/);
    expect(scriptSrcMatch).toBeTruthy();
    expect(scriptSrcMatch![0]).not.toContain("unsafe-inline");
    expect(scriptSrcMatch![0]).not.toContain("unsafe-eval");
  });

  it("generates a fresh random nonce on every call", () => {
    const req1 = new NextRequest("https://localhost:3443/mail");
    const req2 = new NextRequest("https://localhost:3443/mail");
    const nonce1 = middleware(req1).headers.get("x-nonce");
    const nonce2 = middleware(req2).headers.get("x-nonce");
    expect(nonce1).toBeTruthy();
    expect(nonce2).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);
  });
});
