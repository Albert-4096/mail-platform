import { createHash, timingSafeEqual } from "node:crypto";
import PostalMime, { type Address } from "postal-mime";
import { NextResponse } from "next/server";
import { formatAddress } from "@/lib/mail/addresses";
import { storeInboundMessage } from "@/lib/mail/ingest";
import { getRecipientUserIds } from "@/lib/mail/owners";

const MAX_BYTES = 26 * 1024 * 1024; // Cloudflare rejects inbound mail over 25 MiB.

const sha256 = (value: string) => createHash("sha256").update(value).digest();

const mailboxes = (list: Address[] | undefined) =>
  (list ?? []).flatMap((a) => a.group ?? [a]).filter((a) => a.address);

// Raw mail from the Cloudflare Email Worker (worker/). It calls once per envelope
// recipient, and that recipient (not the To header) decides whose mailbox it is.
export async function POST(req: Request): Promise<Response> {
  const secret = process.env.INBOUND_SECRET;
  if (!secret) return NextResponse.json({ error: "inbound_not_configured" }, { status: 500 });
  if (!timingSafeEqual(sha256(req.headers.get("authorization") ?? ""), sha256(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const recipient = req.headers.get("x-envelope-to");
  if (!recipient) return NextResponse.json({ error: "missing_recipient" }, { status: 400 });

  const raw = await req.arrayBuffer();
  if (raw.byteLength > MAX_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413 });

  const mail = await PostalMime.parse(raw, { attachmentEncoding: "arraybuffer" });
  const from = mailboxes(mail.from ? [mail.from] : [])[0];
  const to = mailboxes(mail.to).map((a) => a.address!);
  const [userId] = await getRecipientUserIds([recipient]);
  if (!userId) return NextResponse.json({ error: "no_mailbox" }, { status: 503 });

  await storeInboundMessage(userId, {
    // Without a Message-ID, a digest of the message still recognizes a retry.
    messageId: mail.messageId ?? `<${createHash("sha256").update(Buffer.from(raw)).digest("hex")}@no-message-id>`,
    inReplyTo: mail.inReplyTo ?? null,
    references: mail.references ?? null,
    from: from ? formatAddress({ name: from.name || undefined, email: from.address! }) : (req.headers.get("x-envelope-from") ?? "unknown"),
    to: to.length > 0 ? to : [recipient],
    cc: mailboxes(mail.cc).map((a) => a.address!),
    replyTo: mailboxes(mail.replyTo)[0]?.address ?? null,
    subject: mail.subject ?? "",
    html: mail.html ?? "",
    text: mail.text ?? "",
    receivedAt: new Date(),
    attachments: mail.attachments.map((a) => ({
      filename: a.filename ?? "attachment",
      contentType: a.mimeType,
      content: Buffer.from(a.content as ArrayBuffer),
    })),
  });
  return NextResponse.json({ status: "stored" });
}
