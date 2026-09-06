import { auth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";
import { checkRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";

const { GET: authGet, POST: authPost } = toNextJsHandler(auth);

export const GET = authGet;

export async function POST(req: NextRequest) {
  if (req.nextUrl.pathname.endsWith("/sign-in/email")) {
    const ip = req.headers.get("x-forwarded-for") ?? "unknown";
    const body = await req.clone().json().catch(() => ({}) as Record<string, unknown>);
    const email = typeof body.email === "string" ? body.email.toLowerCase() : "unknown";

    if (!checkRateLimit(`login-ip:${ip}`, 10, 60_000) || !checkRateLimit(`login-acct:${email}`, 5, 60_000)) {
      return NextResponse.json({ error: "too_many_requests" }, { status: 429 });
    }
  }
  return authPost(req);
}
