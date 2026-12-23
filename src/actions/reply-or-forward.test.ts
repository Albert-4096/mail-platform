import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } }) } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

const sendEmailWithRetryMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/resend", () => ({ sendEmailWithRetry: sendEmailWithRetryMock }));

import { writeFile, rm, mkdir } from "node:fs/promises";
import path from "node:path";
import { auth } from "@/lib/auth";
import { replyOrForward } from "./reply-or-forward";
import { db } from "@/db/client";
import { seedUsers } from "@/test/seed-users";
import { threads, messages, attachments as attachmentsTable, domains, addresses } from "@/db/schema";

describe("replyOrForward", () => {
  let parentId: string;
  let parentThreadId: string;
  let addressId: string;

  beforeEach(async () => {
    await seedUsers("admin");
    sendEmailWithRetryMock.mockReset();
    sendEmailWithRetryMock.mockResolvedValue({ id: "resend-xyz" });
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } } as never);

    // Clear threads (cascades to messages) and domains (cascades addresses) so
    // re-running this suite against the shared dev Postgres instance doesn't hit
    // the messageIdHeader/hostname unique constraints with the fixed values below.
    await db.delete(threads);
    await db.delete(domains);

    const [domain] = await db.insert(domains).values({ hostname: "m.a1024.dev", displayName: "Test" }).returning();
    const [address] = await db.insert(addresses).values({
      domainId: domain!.id, localPart: "me", displayName: "Me", isDefault: true,
    }).returning();
    addressId = address!.id;

    const [thread] = await db.insert(threads).values({ userId: "admin", subject: "Original subject" }).returning();
    parentThreadId = thread!.id;
    const [parent] = await db.insert(messages).values({
      threadId: thread!.id,
      direction: "inbound",
      fromAddress: "friend@example.com",
      toAddresses: ["me@m.a1024.dev"],
      ccAddresses: [],
      subject: "Original subject",
      bodyHtml: "<p>Hi</p>",
      bodyText: "Hi",
      snippet: "Hi",
      status: "received",
      messageIdHeader: "<parent@example.com>",
    }).returning();
    parentId = parent!.id;
  });

  it("reply stays in the same thread with In-Reply-To/References set", async () => {
    const result = await replyOrForward({
      parentMessageId: parentId,
      mode: "reply",
      addressId,
      bodyHtml: "<p>Reply</p>",
      bodyText: "Reply",
    });

    expect(result.threadId).toBe(parentThreadId);
    expect(sendEmailWithRetryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["friend@example.com"],
        subject: "Re: Original subject",
        headers: expect.objectContaining({ "In-Reply-To": "<parent@example.com>" }),
      }),
    );
  });

  it("reply-all cc's the parent's to/cc lists, excluding the sender and de-duplicating", async () => {
    const [thread] = await db.insert(threads).values({ userId: "admin", subject: "Group thread" }).returning();
    const [parent] = await db.insert(messages).values({
      threadId: thread!.id,
      direction: "inbound",
      fromAddress: "friend@example.com",
      // "me@m.a1024.dev" (the sender doing the replying) and "shared@example.com" (present
      // on both lists) exercise the exclusion and de-duplication behavior in one case.
      toAddresses: ["me@m.a1024.dev", "other@example.com", "shared@example.com"],
      ccAddresses: ["cc-only@example.com", "shared@example.com"],
      subject: "Group thread",
      bodyHtml: "<p>Hi all</p>",
      bodyText: "Hi all",
      snippet: "Hi all",
      status: "received",
      messageIdHeader: "<group-parent@example.com>",
    }).returning();

    await replyOrForward({
      parentMessageId: parent!.id,
      mode: "reply-all",
      addressId,
      bodyHtml: "<p>Reply all</p>",
      bodyText: "Reply all",
    });

    const call = sendEmailWithRetryMock.mock.calls[0]![0];
    expect(call.cc).toEqual(["other@example.com", "shared@example.com", "cc-only@example.com"]);
  });

  it("forward starts a new thread with no In-Reply-To/References", async () => {
    const result = await replyOrForward({
      parentMessageId: parentId,
      mode: "forward",
      addressId,
      additionalTo: "other@example.com",
      bodyHtml: "<p>FYI</p>",
      bodyText: "FYI",
    });

    expect(result.threadId).not.toBe(parentThreadId);
    const call = sendEmailWithRetryMock.mock.calls[0]![0];
    expect(call.subject).toBe("Fwd: Original subject");
    expect(call.headers["In-Reply-To"]).toBeUndefined();
  });

  it("forward mode rejects when carried-over attachments exceed the 40MB cap", async () => {
    // 31MB of raw bytes base64-encodes to ~41.3MB, over the cap — the check must be
    // against the encoded string actually sent to Resend, not the decoded byte count.
    const attachmentsDir = process.env.ATTACHMENTS_DIR ?? "./attachments";
    await mkdir(attachmentsDir, { recursive: true });
    const storagePath = `cap-test-${parentId}.bin`;
    const rawBytes = 31 * 1024 * 1024;
    await writeFile(path.join(attachmentsDir, storagePath), Buffer.alloc(rawBytes));

    await db.insert(attachmentsTable).values({
      messageId: parentId,
      filename: "big.bin",
      contentType: "application/octet-stream",
      sizeBytes: rawBytes,
      storagePath,
    });

    try {
      await expect(
        replyOrForward({
          parentMessageId: parentId,
          mode: "forward",
          addressId,
          additionalTo: "other@example.com",
          bodyHtml: "<p>FYI</p>",
          bodyText: "FYI",
        }),
      ).rejects.toThrow("attachments_too_large");
    } finally {
      await rm(path.join(attachmentsDir, storagePath), { force: true });
    }
  });

  it("rejects when there is no session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    await expect(
      replyOrForward({ parentMessageId: parentId, mode: "reply", addressId, bodyHtml: "", bodyText: "" }),
    ).rejects.toThrow("unauthorized");
  });

  it("rejects when the session exists but TOTP is not verified", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: false } } as never);
    await expect(
      replyOrForward({ parentMessageId: parentId, mode: "reply", addressId, bodyHtml: "", bodyText: "" }),
    ).rejects.toThrow("unauthorized");
  });
});
