import { auth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";
import { checkRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";

const { GET: authGet, POST: authPost } = toNextJsHandler(auth);

export const GET = authGet;

// NGINX Proxy Manager's default config APPENDS to X-Forwarded-For rather than
// replacing it, so the header can carry a client-supplied prefix followed by
// the one hop NGINX itself added. Only the LAST entry is the one NGINX itself
// appended and can't be spoofed by the client — using the first entry (or the
// whole header) lets an attacker set an arbitrary value to evade per-IP
// rate-limit buckets.
export function lastForwardedFor(header: string | null): string {
  if (!header) return "unknown";
  const parts = header.split(",").map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1]! : "unknown";
}

export async function POST(req: NextRequest) {
  if (req.nextUrl.pathname.endsWith("/sign-in/email")) {
    const ip = lastForwardedFor(req.headers.get("x-forwarded-for"));
    const body = await req.clone().json().catch(() => ({}) as Record<string, unknown>);
    const email = typeof body.email === "string" ? body.email.toLowerCase() : "unknown";

    if (!checkRateLimit(`login-ip:${ip}`, 10, 60_000) || !checkRateLimit(`login-acct:${email}`, 5, 60_000)) {
      return NextResponse.json({ error: "too_many_requests" }, { status: 429 });
    }
  }
  return authPost(req);
}
