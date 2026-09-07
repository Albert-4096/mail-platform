"use server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireVerifiedSession } from "@/lib/require-session";
import { db } from "@/db/client";
import {
  messages, threads, attachments as attachmentsTable, labels, messageLabels, addresses, domains,
} from "@/db/schema";
import { buildReplyHeaders, buildForwardSubject } from "@/lib/mail/threading";
import { generateMessageId } from "@/lib/mail/message-id";
import { parseAddressList } from "@/lib/mail/addresses";
import { sendEmailWithRetry } from "@/lib/resend";

const MAX_ATTACHMENTS_BYTES = 40 * 1024 * 1024;

const ReplyInput = z.object({
  parentMessageId: z.string().uuid(),
  mode: z.enum(["reply", "reply-all", "forward"]),
  addressId: z.string().uuid(),
  additionalTo: z.string().optional(),
  bodyHtml: z.string(),
  bodyText: z.string(),
}).strict();

export async function replyOrForward(input: unknown): Promise<{ threadId: string; messageId: string }> {
  await requireVerifiedSession();

  const parsed = ReplyInput.parse(input);

  const parent = await db.query.messages.findFirst({ where: eq(messages.id, parsed.parentMessageId) });
  if (!parent) throw new Error("parent_not_found");

  // Resolve the real sender identity server-side from addressId, the same way
  // sendMessage does — never trust a client-supplied fromAddress/fromDomain.
  const address = await db.query.addresses.findFirst({ where: eq(addresses.id, parsed.addressId) });
  if (!address) throw new Error("unknown_address");
  const domain = await db.query.domains.findFirst({ where: eq(domains.id, address.domainId) });
  if (!domain) throw new Error("unknown_domain");

  const fromAddress = `${address.displayName} <${address.localPart}@${domain.hostname}>`;
  const messageIdHeader = generateMessageId(domain.hostname);
  let subject: string;
  let to: string[];
  let cc: string[] = [];
  let inReplyTo: string | null = null;
  let references: string | null = null;
  let outgoingAttachments: { filename: string; content: string }[] = [];
  let threadId = parent.threadId;

  if (parsed.mode === "forward") {
    subject = buildForwardSubject(parent.subject);
    to = parsed.additionalTo ? parseAddressList(parsed.additionalTo).map((a) => a.email) : [];

    // Known gap: this only finds attachments persisted by inbound webhook ingestion
    // (Task 19). Task 15 (compose/send) does not persist outbound attachments to this
    // table, so forwarding a message that this app originally SENT (not received) will
    // find zero rows here and silently carry over no attachments.
    const parentAttachments = await db.query.attachments.findMany({
      where: eq(attachmentsTable.messageId, parent.id),
    });
    const attachmentsDir = process.env.ATTACHMENTS_DIR ?? "./attachments";
    outgoingAttachments = await Promise.all(
      parentAttachments.map(async (a) => ({
        filename: a.filename,
        content: (await readFile(path.join(attachmentsDir, a.storagePath))).toString("base64"),
      })),
    );
    // Measure the base64 STRING length, not the decoded byte count — `Buffer.byteLength(str, "base64")`
    // decodes back to raw bytes, undercounting by the ~4/3 base64 inflation factor. Task 15's review
    // caught this exact mistake in its own equivalent check; `a.content` here already IS the encoded
    // payload sent to Resend, so `.length` (a base64 string is ASCII) is the correct measure.
    const totalBytes = outgoingAttachments.reduce((sum, a) => sum + a.content.length, 0);
    if (totalBytes > MAX_ATTACHMENTS_BYTES) throw new Error("attachments_too_large");

    const [newThread] = await db.insert(threads).values({ subject }).returning();
    threadId = newThread!.id;
  } else {
    const replyHeaders = buildReplyHeaders({
      subject: parent.subject,
      messageIdHeader: parent.messageIdHeader,
      referencesHeader: parent.referencesHeader,
    });
    subject = replyHeaders.subject;
    inReplyTo = replyHeaders.inReplyTo;
    references = replyHeaders.references;
    to = [parent.replyTo ?? parent.fromAddress];
    if (parsed.mode === "reply-all") {
      // Exclude every configured send-as address (not just the one used to send this
      // reply) case-insensitively, so replying-all with multiple send-as identities
      // never CC's yourself under a different owned address or a different casing.
      const allAddresses = await db.query.addresses.findMany({ with: { domain: true } });
      const ownedEmails = new Set(
        allAddresses
          .filter((a) => a.domain)
          .map((a) => `${a.localPart}@${a.domain!.hostname}`.toLowerCase()),
      );
      cc = [...new Set([...parent.toAddresses, ...parent.ccAddresses])]
        .filter((a) => !ownedEmails.has(a.toLowerCase()));
    }
  }

  const [message] = await db.insert(messages).values({
    threadId,
    direction: "outbound",
    fromAddress,
    toAddresses: to,
    ccAddresses: cc,
    bccAddresses: [],
    subject,
    bodyHtml: parsed.bodyHtml,
    bodyText: parsed.bodyText,
    snippet: parsed.bodyText.slice(0, 200),
    status: "queued",
    messageIdHeader,
    inReplyToHeader: inReplyTo,
    referencesHeader: references,
  }).returning();

  const sentLabel = await db.query.labels.findFirst({ where: eq(labels.name, "Sent") });
  if (sentLabel) {
    await db.insert(messageLabels).values({ messageId: message!.id, labelId: sentLabel.id });
  }

  try {
    const result = await sendEmailWithRetry({
      from: fromAddress,
      to,
      cc,
      subject,
      html: parsed.bodyHtml,
      text: parsed.bodyText,
      headers: {
        "Message-Id": messageIdHeader,
        ...(inReplyTo ? { "In-Reply-To": inReplyTo } : {}),
        ...(references ? { References: references } : {}),
      },
      attachments: outgoingAttachments,
    });
    await db.update(messages).set({ status: "sent", resendId: result.id }).where(eq(messages.id, message!.id));
  } catch (err) {
    await db.update(messages).set({ status: "failed" }).where(eq(messages.id, message!.id));
    throw err;
  }

  await db.update(threads).set({ lastMessageAt: new Date() }).where(eq(threads.id, threadId));

  return { threadId, messageId: message!.id };
}
