import { and, eq } from "drizzle-orm";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { messages, threads, attachments as attachmentsTable, labels, messageLabels } from "@/db/schema";
import { sanitizeHtml, blockRemoteImages } from "./sanitize";
import { findMatchingThread, type ThreadableMessage } from "./threading";
import { parseMailbox } from "./display";
import { getAdminUserId, getAllAddresses, getRecipientUserIds } from "./owners";
import { textToHtml } from "./text-to-html";
import { getResendClient, type ResendAccount } from "@/lib/resend";
import { publishEvent } from "@/lib/events";
import { sendNtfyNotification } from "@/lib/ntfy";
import { sendPush } from "@/lib/push";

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

export interface InboundMessage {
  messageId: string;
  inReplyTo: string | null;
  references: string | null;
  from: string;
  to: string[];
  cc: string[];
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
  receivedAt: Date;
  resendId?: string;
  attachments: { filename: string; contentType: string; content: Buffer }[];
}

const bareEmail = (raw: string) => parseMailbox(raw).email.toLowerCase();

export async function processInboundEmail(data: InboundWebhookData, account: ResendAccount = "main"): Promise<void> {
  const resend = getResendClient(account);
  // The webhook payload is metadata-only; the full body/attachments are fetched separately.
  // The installed resend SDK wraps this in a { data, error } envelope (confirmed against the
  // SDK's own .d.ts types), and each attachment entry carries only metadata (id/filename/size/
  // content_type) with no inline base64 body — content is fetched per-attachment below via the
  // dedicated attachments endpoint, which returns a signed download_url.
  const { data: full, error } = await resend.emails.receiving.get(data.email_id);
  if (error || !full) {
    throw new Error(`Resend receiving.get failed: ${error?.message ?? "no data"}`);
  }

  const attachments: InboundMessage["attachments"] = [];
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
    attachments.push({
      filename: att.filename ?? attData.filename ?? "attachment",
      contentType: att.content_type,
      content: Buffer.from(await response.arrayBuffer()),
    });
  }

  const recipients = [...data.to, ...(data.cc ?? [])].map(bareEmail);
  for (const userId of await getRecipientUserIds(recipients)) {
    await storeInboundMessage(userId, {
      messageId: data.message_id,
      inReplyTo: data.in_reply_to ?? null,
      references: data.references ?? null,
      from: data.from,
      to: data.to,
      cc: data.cc ?? [],
      subject: data.subject,
      html: full.html ?? "",
      text: full.text ?? "",
      receivedAt: new Date(data.created_at),
      resendId: data.email_id,
      attachments,
    });
  }
}

// Stores one message in one user's mailbox. Safe to repeat: a message the user
// already received is skipped, so a sender's or Worker's retry never duplicates it.
export async function storeInboundMessage(userId: string, mail: InboundMessage): Promise<void> {
  const candidateRows = (await db.query.threads.findMany({
    where: eq(threads.userId, userId),
    columns: {},
    with: {
      messages: {
        columns: {
          id: true, threadId: true, direction: true, messageIdHeader: true, referencesHeader: true,
          subject: true, fromAddress: true, toAddresses: true, ccAddresses: true, createdAt: true,
        },
      },
    },
  }))
    .flatMap((t) => t.messages)
    // findMatchingThread takes the first fallback match, so the most recently
    // active thread has to come first when several match by subject+participants.
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  if (candidateRows.some((m) => m.direction === "inbound" && m.messageIdHeader === mail.messageId)) return;

  // findMatchingThread compares addresses exactly, so both sides are reduced to
  // bare lower-case addresses here.
  const candidates: ThreadableMessage[] = candidateRows.map((row) => ({
    ...row,
    fromAddress: bareEmail(row.fromAddress),
    toAddresses: row.toAddresses.map(bareEmail),
    ccAddresses: row.ccAddresses.map(bareEmail),
  }));

  // Exclude our own configured addresses from the participant-overlap fallback
  // match (see threading.ts's findMatchingThread doc comment) — otherwise the
  // shared "to" address that's present on every thread makes the overlap check
  // a no-op, letting a spoofed subject line graft a message into any thread.
  const ownAddresses = (await getAllAddresses()).filter((a) => a.ownerId === userId).map((a) => a.email);

  const matchedThreadId = findMatchingThread(
    {
      inReplyTo: mail.inReplyTo,
      references: mail.references,
      subject: mail.subject,
      from: bareEmail(mail.from),
      to: mail.to.map(bareEmail),
      receivedAt: mail.receivedAt,
    },
    candidates,
    ownAddresses,
  );

  const messageId = randomUUID();
  const attachmentsDir = process.env.ATTACHMENTS_DIR ?? "./attachments";
  const attachmentRows: (typeof attachmentsTable.$inferInsert)[] = [];
  for (const att of mail.attachments) {
    // The filename is sender-controlled and untrusted. path.basename strips any
    // directory components (e.g. "../../../etc/cron.d/x") so the randomUUID()-prefixed
    // name below can never traverse outside attachmentsDir via path.join.
    const filename = path.basename(att.filename) || "attachment";
    // The UTF-8 name on disk is capped: filesystems allow 255 bytes.
    const storagePath = path.join(messageId, `${randomUUID()}-${filename.slice(-60)}`);
    const fullPath = path.join(attachmentsDir, storagePath);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, att.content);
    attachmentRows.push({
      messageId, filename, contentType: att.contentType, sizeBytes: att.content.byteLength, storagePath,
    });
  }

  const threadId = await db.transaction(async (tx) => {
    const id = matchedThreadId
      ?? (await tx.insert(threads).values({ userId, subject: mail.subject }).returning())[0]!.id;
    await tx.insert(messages).values({
      id: messageId,
      threadId: id,
      direction: "inbound",
      fromAddress: mail.from,
      toAddresses: mail.to,
      ccAddresses: mail.cc,
      replyTo: mail.replyTo,
      subject: mail.subject,
      bodyHtml: blockRemoteImages(sanitizeHtml(mail.html || textToHtml(mail.text))),
      bodyText: mail.text,
      snippet: mail.text.slice(0, 200),
      status: "received",
      messageIdHeader: mail.messageId,
      inReplyToHeader: mail.inReplyTo,
      referencesHeader: mail.references,
      resendId: mail.resendId,
    });
    await tx.update(threads).set({ lastMessageAt: new Date() }).where(eq(threads.id, id));
    const inbox = await tx.query.labels.findFirst({ where: and(eq(labels.name, "Inbox"), eq(labels.isSystem, true)) });
    if (inbox) await tx.insert(messageLabels).values({ messageId, labelId: inbox.id });
    if (attachmentRows.length > 0) await tx.insert(attachmentsTable).values(attachmentRows);
    return id;
  });

  publishEvent({ type: "new-message", userId, threadId, messageId });
  await notify(userId, threadId, mail);
}

async function notify(userId: string, threadId: string, mail: InboundMessage): Promise<void> {
  const subject = mail.subject || "(no subject)";
  const pushed = await sendPush(userId, {
    title: parseMailbox(mail.from).name,
    body: subject,
    url: `/mail?thread=${threadId}`,
  }).catch((err) => {
    console.error("web push failed", err);
    return 0;
  });
  // ntfy is one shared topic that only the admin reads.
  if (pushed > 0 || userId !== (await getAdminUserId())) return;

  // Dynamic content (from/subject) is sender-controlled, so it goes in the plain-text
  // body rather than an ntfy header, which would otherwise let a crafted header value
  // (e.g. embedded CRLFs) break or inject other headers in the request.
  sendNtfyNotification({
    title: "New email",
    message: `From: ${mail.from}\nSubject: ${subject}`,
    tags: ["envelope"],
    click: process.env.NEXT_PUBLIC_APP_URL,
  }).catch((err) => {
    console.error("ntfy notification failed", err);
  });
}
