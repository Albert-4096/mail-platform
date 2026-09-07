import { eq, desc } from "drizzle-orm";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { messages, threads, attachments as attachmentsTable, labels, messageLabels } from "@/db/schema";
import { sanitizeHtml, blockRemoteImages } from "./sanitize";
import { findMatchingThread, type ThreadableMessage } from "./threading";
import { getResendClient } from "@/lib/resend";
import { publishEvent } from "@/lib/events";
import { sendNtfyNotification } from "@/lib/ntfy";

export interface InboundWebhookData {
  email_id: string;
  message_id: string;
  in_reply_to?: string | null;
  references?: string | null;
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  created_at: string;
}

export async function processInboundEmail(data: InboundWebhookData): Promise<void> {
  const resend = getResendClient();
  // The webhook payload is metadata-only; the full body/attachments are fetched separately.
  // The installed resend SDK wraps this in a { data, error } envelope (confirmed against the
  // SDK's own .d.ts types), and each attachment entry carries only metadata (id/filename/size/
  // content_type) with no inline base64 body — content is fetched per-attachment below via the
  // dedicated attachments endpoint, which returns a signed download_url.
  const { data: full, error } = await resend.emails.receiving.get(data.email_id);
  if (error || !full) {
    throw new Error(`Resend receiving.get failed: ${error?.message ?? "no data"}`);
  }

  const candidateRows = await db.query.messages.findMany({
    columns: {
      id: true, threadId: true, messageIdHeader: true, referencesHeader: true,
      subject: true, fromAddress: true, toAddresses: true, ccAddresses: true, createdAt: true,
    },
    // Compensating fix (known gap in Task 12's findMatchingThread, parked for this call site):
    // findMatchingThread's fallback does an unsorted `find`, so without an explicit order the
    // match is query-plan-dependent. Most-recently-active thread wins when multiple candidates
    // match by subject+participants.
    orderBy: [desc(messages.createdAt)],
  });

  // Compensating fix (known gap in Task 12's findMatchingThread, parked for this call site):
  // its participant-overlap check does exact string comparison, so normalize case here on both
  // the DB candidate rows and the inbound message's own from/to before matching.
  const candidates: ThreadableMessage[] = candidateRows.map((row) => ({
    ...row,
    fromAddress: row.fromAddress.toLowerCase(),
    toAddresses: row.toAddresses.map((a) => a.toLowerCase()),
    ccAddresses: row.ccAddresses.map((a) => a.toLowerCase()),
  }));

  // Exclude the mailbox's own configured addresses from the participant-overlap
  // fallback match (see threading.ts's findMatchingThread doc comment) — otherwise
  // the shared "to" address that's present on every thread makes the overlap check
  // a no-op, letting a spoofed subject line graft a message into any thread.
  const ownAddressRows = await db.query.addresses.findMany({ with: { domain: true } });
  const ownAddresses = ownAddressRows
    .filter((a) => a.domain)
    .map((a) => `${a.localPart}@${a.domain!.hostname}`.toLowerCase());

  let threadId = findMatchingThread(
    {
      inReplyTo: data.in_reply_to ?? null,
      references: data.references ?? null,
      subject: data.subject,
      from: data.from.toLowerCase(),
      to: data.to.map((t) => t.toLowerCase()),
      receivedAt: new Date(data.created_at),
    },
    candidates,
    ownAddresses,
  );

  if (!threadId) {
    const [newThread] = await db.insert(threads).values({ subject: data.subject }).returning();
    threadId = newThread!.id;
  }

  const sanitizedHtml = blockRemoteImages(sanitizeHtml(full.html ?? ""));

  const [message] = await db.insert(messages).values({
    threadId,
    direction: "inbound",
    fromAddress: data.from,
    toAddresses: data.to,
    ccAddresses: data.cc ?? [],
    subject: data.subject,
    bodyHtml: sanitizedHtml,
    bodyText: full.text ?? "",
    snippet: (full.text ?? "").slice(0, 200),
    status: "received",
    messageIdHeader: data.message_id,
    inReplyToHeader: data.in_reply_to ?? null,
    referencesHeader: data.references ?? null,
    resendId: data.email_id,
  }).returning();

  await db.update(threads).set({ lastMessageAt: new Date() }).where(eq(threads.id, threadId));

  const inboxLabel = await db.query.labels.findFirst({ where: eq(labels.name, "Inbox") });
  if (inboxLabel) {
    await db.insert(messageLabels).values({ messageId: message!.id, labelId: inboxLabel.id });
  }

  const attachmentsDir = process.env.ATTACHMENTS_DIR ?? "./attachments";
  for (const att of full.attachments ?? []) {
    const { data: attData, error: attError } = await resend.emails.receiving.attachments.get({
      emailId: data.email_id,
      id: att.id,
    });
    if (attError || !attData) {
      console.error(`Failed to fetch attachment metadata for email ${data.email_id}, attachment ${att.id}:`, attError);
      continue;
    }

    const response = await fetch(attData.download_url);
    if (!response.ok) {
      console.error(`Failed to download attachment ${att.id} for email ${data.email_id}: HTTP ${response.status}`);
      continue;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    // att.filename/attData.filename come from the inbound email's attachment metadata —
    // sender-controlled and untrusted. path.basename strips any directory components
    // (e.g. "../../../etc/cron.d/x") so the randomUUID()-prefixed name below can never
    // traverse outside attachmentsDir via path.join.
    const rawFilename = att.filename ?? attData.filename ?? "attachment";
    const filename = path.basename(rawFilename) || "attachment";

    const relativePath = path.join(message!.id, `${randomUUID()}-${filename}`);
    const fullPath = path.join(attachmentsDir, relativePath);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, buffer);
    await db.insert(attachmentsTable).values({
      messageId: message!.id,
      filename,
      contentType: att.content_type,
      sizeBytes: buffer.byteLength,
      storagePath: relativePath,
    });
  }

  publishEvent({ type: "new-message", threadId, messageId: message!.id });

  // Dynamic content (from/subject) is sender-controlled, so it goes in the plain-text
  // body rather than an ntfy header, which would otherwise let a crafted header value
  // (e.g. embedded CRLFs) break or inject other headers in the request.
  sendNtfyNotification({
    title: "New email",
    message: `From: ${data.from}\nSubject: ${data.subject || "(no subject)"}`,
    tags: ["envelope"],
    click: process.env.NEXT_PUBLIC_APP_URL,
  }).catch((err) => {
    console.error("ntfy notification failed", err);
  });
}
