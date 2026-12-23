import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.mock factories are hoisted above top-level const declarations in this file, so the
// mocks they reference must be created via vi.hoisted (same pattern as reply-or-forward.test.ts).
const receivingGetMock = vi.hoisted(() => vi.fn());
const receivingAttachmentsGetMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/resend", () => ({
  getResendClient: () => ({
    emails: { receiving: { get: receivingGetMock, attachments: { get: receivingAttachmentsGetMock } } },
  }),
}));

const publishEventMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/events", () => ({ publishEvent: publishEventMock }));

const sendNtfyNotificationMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/lib/ntfy", () => ({ sendNtfyNotification: sendNtfyNotificationMock }));

import { processInboundEmail } from "./ingest";
import { db } from "@/db/client";
import { seedUsers } from "@/test/seed-users";
import { labels, messages, threads, attachments as attachmentsTable } from "@/db/schema";
import { eq } from "drizzle-orm";
import { mkdir, rm, readFile } from "node:fs/promises";
import path from "node:path";

const fetchMock = vi.fn();

describe("processInboundEmail", () => {
  beforeEach(async () => {
    await seedUsers("admin");
    publishEventMock.mockReset();
    sendNtfyNotificationMock.mockReset();
    sendNtfyNotificationMock.mockResolvedValue(undefined);
    receivingGetMock.mockReset();
    receivingAttachmentsGetMock.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    process.env.ATTACHMENTS_DIR = "./tmp-test-attachments";
    await rm(process.env.ATTACHMENTS_DIR, { recursive: true, force: true });
    await mkdir(process.env.ATTACHMENTS_DIR, { recursive: true });

    // Clear threads (cascades to messages/messageLabels) so re-running this suite against
    // the shared dev Postgres instance doesn't hit the messageIdHeader unique constraint,
    // and so findMatchingThread's candidate query doesn't see stale rows from other suites.
    await db.delete(threads);

    const existing = await db.query.labels.findFirst({ where: eq(labels.name, "Inbox") });
    if (!existing) await db.insert(labels).values({ name: "Inbox", isSystem: true });
  });

  it("stores a new inbound message on a new thread, sanitized, with the Inbox label", async () => {
    // The installed resend SDK wraps this call's result in a { data, error } envelope
    // (not a bare object), confirmed against the SDK's own .d.ts types.
    receivingGetMock.mockResolvedValue({
      data: {
        html: '<p>Hi</p><script>alert(1)</script>',
        text: "Hi",
        attachments: [],
      },
      error: null,
    });

    await processInboundEmail({
      email_id: "resend-inbound-1",
      message_id: "<incoming@example.com>",
      in_reply_to: null,
      references: null,
      from: "friend@example.com",
      to: ["me@m.a1024.dev"],
      cc: [],
      subject: "New conversation",
      created_at: new Date().toISOString(),
    });

    const stored = await db.query.messages.findFirst({ where: eq(messages.messageIdHeader, "<incoming@example.com>") });
    expect(stored).toBeTruthy();
    expect(stored!.bodyHtml).not.toContain("script");
    expect(stored!.status).toBe("received");
    expect(publishEventMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: "new-message", threadId: stored!.threadId }),
    );
    expect(sendNtfyNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("friend@example.com"),
      }),
    );
  });

  it("logs but does not throw when the ntfy notification fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendNtfyNotificationMock.mockRejectedValue(new Error("ntfy_down"));

    receivingGetMock.mockResolvedValue({
      data: { html: "<p>Hi</p>", text: "Hi", attachments: [] },
      error: null,
    });

    await expect(
      processInboundEmail({
        email_id: "resend-inbound-ntfy-fail",
        message_id: "<ntfy-fail@example.com>",
        in_reply_to: null,
        references: null,
        from: "friend@example.com",
        to: ["me@m.a1024.dev"],
        cc: [],
        subject: "Hi",
        created_at: new Date().toISOString(),
      }),
    ).resolves.toBeUndefined();

    // Flush the unawaited .catch() microtask before asserting.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errorSpy).toHaveBeenCalledWith("ntfy notification failed", expect.any(Error));

    errorSpy.mockRestore();
  });

  it("threads a reply onto the parent's thread via In-Reply-To", async () => {
    const [thread] = await db.insert(threads).values({ userId: "admin", subject: "Original" }).returning();
    await db.insert(messages).values({
      threadId: thread!.id,
      direction: "outbound",
      fromAddress: "me@m.a1024.dev",
      toAddresses: ["friend@example.com"],
      ccAddresses: [],
      subject: "Original",
      bodyHtml: "<p>Hi</p>",
      bodyText: "Hi",
      snippet: "Hi",
      status: "sent",
      messageIdHeader: "<original@m.a1024.dev>",
    });

    receivingGetMock.mockResolvedValue({
      data: { html: "<p>Reply</p>", text: "Reply", attachments: [] },
      error: null,
    });

    await processInboundEmail({
      email_id: "resend-inbound-2",
      message_id: "<reply@example.com>",
      in_reply_to: "<original@m.a1024.dev>",
      references: "<original@m.a1024.dev>",
      from: "friend@example.com",
      to: ["me@m.a1024.dev"],
      cc: [],
      subject: "Re: Original",
      created_at: new Date().toISOString(),
    });

    const stored = await db.query.messages.findFirst({ where: eq(messages.messageIdHeader, "<reply@example.com>") });
    expect(stored!.threadId).toBe(thread!.id);
  });

  it("matches an existing thread via case-insensitive participant overlap in the fallback path", async () => {
    // Compensating fix for a known gap in Task 12's findMatchingThread: its participant-overlap
    // check does exact string comparison, so this exercises the case-insensitive normalization
    // this call site is responsible for applying (both to the DB candidate rows and to the
    // inbound message's own from/to).
    const [thread] = await db.insert(threads).values({ userId: "admin", subject: "Weekly sync" }).returning();
    await db.insert(messages).values({
      threadId: thread!.id,
      direction: "outbound",
      fromAddress: "ME@M.A1024.DEV",
      toAddresses: ["Friend@Example.com"],
      ccAddresses: [],
      subject: "Weekly sync",
      bodyHtml: "<p>Hi</p>",
      bodyText: "Hi",
      snippet: "Hi",
      status: "sent",
      messageIdHeader: "<weekly-1@m.a1024.dev>",
    });

    receivingGetMock.mockResolvedValue({
      data: { html: "<p>Reply</p>", text: "Reply", attachments: [] },
      error: null,
    });

    await processInboundEmail({
      email_id: "resend-inbound-3",
      message_id: "<weekly-reply@example.com>",
      in_reply_to: null,
      references: null,
      from: "friend@example.com",
      to: ["me@m.a1024.dev"],
      cc: [],
      subject: "Re: Weekly sync",
      created_at: new Date().toISOString(),
    });

    const stored = await db.query.messages.findFirst({ where: eq(messages.messageIdHeader, "<weekly-reply@example.com>") });
    expect(stored!.threadId).toBe(thread!.id);
  });

  it("picks the most recently active same-subject thread when multiple candidates match by fallback", async () => {
    // Compensating fix for a known gap in Task 12's findMatchingThread: its fallback
    // match order is whatever the candidates array happens to contain, since it does no
    // sorting itself. This exercises this call site's explicit orderBy desc(createdAt).
    const [olderThread] = await db.insert(threads).values({ userId: "admin", subject: "Status update" }).returning();
    await db.insert(messages).values({
      threadId: olderThread!.id,
      direction: "outbound",
      fromAddress: "me@m.a1024.dev",
      toAddresses: ["friend@example.com"],
      ccAddresses: [],
      subject: "Status update",
      bodyHtml: "<p>Old</p>",
      bodyText: "Old",
      snippet: "Old",
      status: "sent",
      messageIdHeader: "<status-old@m.a1024.dev>",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });

    const [newerThread] = await db.insert(threads).values({ userId: "admin", subject: "Status update" }).returning();
    await db.insert(messages).values({
      threadId: newerThread!.id,
      direction: "outbound",
      fromAddress: "me@m.a1024.dev",
      toAddresses: ["friend@example.com"],
      ccAddresses: [],
      subject: "Status update",
      bodyHtml: "<p>New</p>",
      bodyText: "New",
      snippet: "New",
      status: "sent",
      messageIdHeader: "<status-new@m.a1024.dev>",
      createdAt: new Date("2026-06-01T00:00:00Z"),
    });

    receivingGetMock.mockResolvedValue({
      data: { html: "<p>Reply</p>", text: "Reply", attachments: [] },
      error: null,
    });

    await processInboundEmail({
      email_id: "resend-inbound-4",
      message_id: "<status-reply@example.com>",
      in_reply_to: null,
      references: null,
      from: "friend@example.com",
      to: ["me@m.a1024.dev"],
      cc: [],
      subject: "Re: Status update",
      created_at: new Date("2026-06-02T00:00:00Z").toISOString(),
    });

    const stored = await db.query.messages.findFirst({ where: eq(messages.messageIdHeader, "<status-reply@example.com>") });
    expect(stored!.threadId).toBe(newerThread!.id);
  });

  it("downloads an attachment via the signed URL and stores it on disk and in the attachments table", async () => {
    const fileBytes = new TextEncoder().encode("PDF-BYTES-CONTENT");

    receivingGetMock.mockResolvedValue({
      data: {
        html: "<p>See attached</p>",
        text: "See attached",
        attachments: [
          { id: "att-1", filename: "invoice.pdf", size: fileBytes.byteLength, content_type: "application/pdf", content_id: null, content_disposition: "attachment" },
        ],
      },
      error: null,
    });
    receivingAttachmentsGetMock.mockResolvedValue({
      data: {
        id: "att-1",
        filename: "invoice.pdf",
        size: fileBytes.byteLength,
        content_type: "application/pdf",
        content_disposition: "attachment",
        download_url: "https://cdn.resend.example/download/att-1",
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
      error: null,
    });
    fetchMock.mockResolvedValue({ ok: true, status: 200, arrayBuffer: async () => fileBytes.buffer });

    await processInboundEmail({
      email_id: "resend-inbound-5",
      message_id: "<with-attachment@example.com>",
      in_reply_to: null,
      references: null,
      from: "friend@example.com",
      to: ["me@m.a1024.dev"],
      cc: [],
      subject: "Invoice",
      created_at: new Date().toISOString(),
    });

    expect(fetchMock).toHaveBeenCalledWith("https://cdn.resend.example/download/att-1");

    const stored = await db.query.messages.findFirst({ where: eq(messages.messageIdHeader, "<with-attachment@example.com>") });
    const storedAttachment = await db.query.attachments.findFirst({ where: eq(attachmentsTable.messageId, stored!.id) });
    expect(storedAttachment).toBeTruthy();
    expect(storedAttachment!.filename).toBe("invoice.pdf");
    expect(storedAttachment!.contentType).toBe("application/pdf");
    expect(storedAttachment!.sizeBytes).toBe(fileBytes.byteLength);

    const written = await readFile(path.join(process.env.ATTACHMENTS_DIR!, storedAttachment!.storagePath));
    expect(written.toString()).toBe("PDF-BYTES-CONTENT");
  });

  it("sanitizes a path-traversal filename to its basename before writing to disk", async () => {
    const fileBytes = new TextEncoder().encode("X");

    receivingGetMock.mockResolvedValue({
      data: {
        html: "<p>Hi</p>",
        text: "Hi",
        attachments: [
          { id: "att-evil", filename: "../../../etc/cron.d/x", size: fileBytes.byteLength, content_type: "text/plain", content_id: null, content_disposition: "attachment" },
        ],
      },
      error: null,
    });
    receivingAttachmentsGetMock.mockResolvedValue({
      data: {
        id: "att-evil",
        filename: "../../../etc/cron.d/x",
        size: fileBytes.byteLength,
        content_type: "text/plain",
        content_disposition: "attachment",
        download_url: "https://cdn.resend.example/download/att-evil",
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
      error: null,
    });
    fetchMock.mockResolvedValue({ ok: true, status: 200, arrayBuffer: async () => fileBytes.buffer });

    await processInboundEmail({
      email_id: "resend-inbound-6",
      message_id: "<traversal@example.com>",
      in_reply_to: null,
      references: null,
      from: "friend@example.com",
      to: ["me@m.a1024.dev"],
      cc: [],
      subject: "Malicious filename",
      created_at: new Date().toISOString(),
    });

    const stored = await db.query.messages.findFirst({ where: eq(messages.messageIdHeader, "<traversal@example.com>") });
    const storedAttachment = await db.query.attachments.findFirst({ where: eq(attachmentsTable.messageId, stored!.id) });
    expect(storedAttachment!.filename).toBe("x");
    expect(storedAttachment!.storagePath).not.toContain("..");
    expect(storedAttachment!.storagePath.split(path.sep)).not.toContain("etc");

    const written = await readFile(path.join(process.env.ATTACHMENTS_DIR!, storedAttachment!.storagePath));
    expect(written.toString()).toBe("X");
  });

  it("skips an attachment (without storing it) when the signed-URL download fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    receivingGetMock.mockResolvedValue({
      data: {
        html: "<p>Hi</p>",
        text: "Hi",
        attachments: [
          { id: "att-gone", filename: "expired.pdf", size: 10, content_type: "application/pdf", content_id: null, content_disposition: "attachment" },
        ],
      },
      error: null,
    });
    receivingAttachmentsGetMock.mockResolvedValue({
      data: {
        id: "att-gone",
        filename: "expired.pdf",
        size: 10,
        content_type: "application/pdf",
        content_disposition: "attachment",
        download_url: "https://cdn.resend.example/download/att-gone",
        expires_at: new Date(Date.now() - 60_000).toISOString(),
      },
      error: null,
    });
    fetchMock.mockResolvedValue({ ok: false, status: 410, arrayBuffer: async () => new ArrayBuffer(0) });

    await processInboundEmail({
      email_id: "resend-inbound-7",
      message_id: "<expired-attachment@example.com>",
      in_reply_to: null,
      references: null,
      from: "friend@example.com",
      to: ["me@m.a1024.dev"],
      cc: [],
      subject: "Expired attachment",
      created_at: new Date().toISOString(),
    });

    const stored = await db.query.messages.findFirst({ where: eq(messages.messageIdHeader, "<expired-attachment@example.com>") });
    const attachmentRows = await db.query.attachments.findMany({ where: eq(attachmentsTable.messageId, stored!.id) });
    expect(attachmentRows).toHaveLength(0);
    expect(errorSpy).toHaveBeenCalled();

    errorSpy.mockRestore();
  });
});
