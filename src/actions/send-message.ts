"use server";
import { z } from "zod";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { messages, threads, addresses, domains, labels, messageLabels } from "@/db/schema";
import { generateMessageId } from "@/lib/mail/message-id";
import { parseAddressList } from "@/lib/mail/addresses";
import { sendEmailWithRetry } from "@/lib/resend";

const MAX_ATTACHMENTS_BYTES = 40 * 1024 * 1024;

const ComposeInput = z.object({
  addressId: z.string().uuid(),
  to: z.string().min(1),
  cc: z.string().optional(),
  bcc: z.string().optional(),
  subject: z.string().max(998),
  bodyHtml: z.string(),
  bodyText: z.string(),
  attachments: z.array(z.object({
    filename: z.string(),
    contentType: z.string(),
    content: z.string(),
  }).strict()).default([]),
}).strict();

export async function sendMessage(input: unknown): Promise<{ threadId: string; messageId: string }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");

  const parsed = ComposeInput.parse(input);

  // a.content is already the base64-encoded payload sent to Resend as-is, so the
  // cap must measure the encoded string's own length, not the decoded byte count
  // (Buffer.byteLength(str, "base64") decodes and returns the *raw* byte length).
  const totalAttachmentBytes = parsed.attachments.reduce(
    (sum, a) => sum + a.content.length,
    0,
  );
  if (totalAttachmentBytes > MAX_ATTACHMENTS_BYTES) {
    throw new Error("attachments_too_large");
  }

  const address = await db.query.addresses.findFirst({ where: eq(addresses.id, parsed.addressId) });
  if (!address) throw new Error("unknown_address");

  const domain = await db.query.domains.findFirst({ where: eq(domains.id, address.domainId) });
  if (!domain) throw new Error("unknown_domain");

  const fromAddress = `${address.displayName} <${address.localPart}@${domain.hostname}>`;
  const messageIdHeader = generateMessageId(domain.hostname);
  const toList = parseAddressList(parsed.to).map((a) => a.email);
  const ccList = parsed.cc ? parseAddressList(parsed.cc).map((a) => a.email) : [];
  const bccList = parsed.bcc ? parseAddressList(parsed.bcc).map((a) => a.email) : [];

  const [thread] = await db.insert(threads).values({ subject: parsed.subject }).returning();

  const [message] = await db.insert(messages).values({
    threadId: thread!.id,
    direction: "outbound",
    fromAddress,
    toAddresses: toList,
    ccAddresses: ccList,
    bccAddresses: bccList,
    subject: parsed.subject,
    bodyHtml: parsed.bodyHtml,
    bodyText: parsed.bodyText,
    snippet: parsed.bodyText.slice(0, 200),
    status: "queued",
    messageIdHeader,
  }).returning();

  const sentLabel = await db.query.labels.findFirst({ where: eq(labels.name, "Sent") });
  if (sentLabel) {
    await db.insert(messageLabels).values({ messageId: message!.id, labelId: sentLabel.id });
  }

  try {
    const result = await sendEmailWithRetry({
      from: fromAddress,
      to: toList,
      cc: ccList,
      bcc: bccList,
      subject: parsed.subject,
      html: parsed.bodyHtml,
      text: parsed.bodyText,
      headers: { "Message-Id": messageIdHeader },
      attachments: parsed.attachments.map((a) => ({ filename: a.filename, content: a.content })),
    });
    await db.update(messages).set({ status: "sent", resendId: result.id }).where(eq(messages.id, message!.id));
  } catch (err) {
    await db.update(messages).set({ status: "failed" }).where(eq(messages.id, message!.id));
    throw err;
  }

  return { threadId: thread!.id, messageId: message!.id };
}
