import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import type { ResendAccount } from "@/lib/resend";
import { verifyResendWebhook } from "@/lib/webhook-verify";
import { db } from "@/db/client";
import { webhookEvents } from "@/db/schema";
import { processInboundEmail } from "@/lib/mail/ingest";

// Envelope shape is deliberately permissive (not .strict()) — this is a third-party
// payload from Resend, not app-owned input, so unrecognized fields must be tolerated
// rather than rejected.
const ResendEventEnvelope = z.object({
  type: z.string(),
  data: z.record(z.string(), z.unknown()),
});

type ResendEvent = z.infer<typeof ResendEventEnvelope>;

// The minimal shape processInboundEmail actually reads off an "email.received" event's
// data before it flows into ingestion logic (see InboundWebhookData in ingest.ts).
const InboundEmailData = z.object({
  email_id: z.string(),
  message_id: z.string(),
  in_reply_to: z.string().nullable().optional(),
  references: z.string().nullable().optional(),
  from: z.string(),
  to: z.array(z.string()),
  cc: z.array(z.string()).optional(),
  subject: z.string(),
  created_at: z.string(),
});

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

  // The secret that matches the signature says which Resend account holds the mail.
  let account: ResendAccount = "main";
  let result = verifyResendWebhook(rawBody, svixHeaders, secret);
  const extraSecret = process.env.RESEND_EXTRA_WEBHOOK_SECRET;
  if (!result.valid && extraSecret) {
    account = "extra";
    result = verifyResendWebhook(rawBody, svixHeaders, extraSecret);
  }
  if (!result.valid) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  const envelopeResult = ResendEventEnvelope.safeParse(result.payload);
  if (!envelopeResult.success) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  const event: ResendEvent = envelopeResult.data;
  const eventId = svixHeaders["svix-id"];

  // Validate the shape processInboundEmail actually reads before recording this
  // delivery as handled, so a malformed payload never gets stuck behind the
  // idempotency check as a silently-swallowed "duplicate" on redelivery.
  let inboundData: z.infer<typeof InboundEmailData> | undefined;
  if (event.type === "email.received") {
    const inboundDataResult = InboundEmailData.safeParse(event.data);
    if (!inboundDataResult.success) {
      return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
    }
    inboundData = inboundDataResult.data;
  }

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

  if (inboundData) {
    // Intentionally not awaited: acknowledge Resend immediately and do the
    // heavier work (body fetch, sanitization, attachment storage) in the
    // background of this same long-lived process (spec §3 — "ack fast").
    void processInboundEmail(inboundData, account).catch((err) => {
      console.error("processInboundEmail failed", { eventId, err });
    });
  }

  return NextResponse.json({ status: "accepted" }, { status: 200 });
}
