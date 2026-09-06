import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { verifyResendWebhook } from "@/lib/webhook-verify";
import { db } from "@/db/client";
import { webhookEvents } from "@/db/schema";
import { processInboundEmail } from "@/lib/mail/ingest";

interface ResendEvent {
  type: string;
  data: Record<string, unknown>;
}

export async function POST(req: Request): Promise<Response> {
  const rawBody = await req.text();
  const svixHeaders = {
    "svix-id": req.headers.get("svix-id") ?? "",
    "svix-timestamp": req.headers.get("svix-timestamp") ?? "",
    "svix-signature": req.headers.get("svix-signature") ?? "",
  };

  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "webhook_not_configured" }, { status: 500 });
  }

  const result = verifyResendWebhook(rawBody, svixHeaders, secret);
  if (!result.valid) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  const event = result.payload as ResendEvent;
  const eventId = svixHeaders["svix-id"];

  const existing = await db.query.webhookEvents.findFirst({ where: eq(webhookEvents.resendEventId, eventId) });
  if (existing) {
    return NextResponse.json({ status: "duplicate" }, { status: 200 });
  }

  try {
    await db.insert(webhookEvents).values({ resendEventId: eventId, type: event.type, payload: event });
  } catch (err) {
    // The findFirst check above and this insert aren't atomic, so two concurrent
    // deliveries of the same svix-id can both pass the check. The unique constraint
    // on resendEventId stops the double-insert; the loser lands here and should be
    // treated as a duplicate rather than surfacing a raw DB error.
    // drizzle-orm wraps the raw postgres error in a DrizzleQueryError, with the
    // actual PostgresError (and its SQLSTATE code) on `.cause`.
    if ((err as { cause?: { code?: string } }).cause?.code === "23505") {
      return NextResponse.json({ status: "duplicate" }, { status: 200 });
    }
    throw err;
  }

  if (event.type === "email.received") {
    // Intentionally not awaited: acknowledge Resend immediately and do the
    // heavier work (body fetch, sanitization, attachment storage) in the
    // background of this same long-lived process (spec §3 — "ack fast").
    void processInboundEmail(event.data as never).catch((err) => {
      console.error("processInboundEmail failed", { eventId, err });
    });
  }

  return NextResponse.json({ status: "accepted" }, { status: 200 });
}
