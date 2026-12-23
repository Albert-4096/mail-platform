import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } }) } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

import { auth } from "@/lib/auth";
import { markThreadRead, moveThread } from "./thread-actions";
import { db } from "@/db/client";
import { seedUsers } from "@/test/seed-users";
import { labels, messages, threads, messageLabels } from "@/db/schema";
import { eq } from "drizzle-orm";

async function seedThread(messageCount: number) {
  const [thread] = await db.insert(threads).values({ userId: "admin", subject: "Test" }).returning();
  const ids: string[] = [];
  for (let i = 0; i < messageCount; i++) {
    const [message] = await db.insert(messages).values({
      threadId: thread!.id, direction: "inbound", fromAddress: "a@example.com",
      toAddresses: [], ccAddresses: [], subject: "Test", bodyHtml: "", bodyText: "",
      snippet: "", status: "received", messageIdHeader: `<x${i}-${thread!.id}@example.com>`,
    }).returning();
    ids.push(message!.id);
  }
  return { threadId: thread!.id, messageIds: ids };
}

describe("thread actions", () => {
  beforeEach(async () => {
    await seedUsers("admin");
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } } as never);
    await db.delete(threads);
    await db.delete(labels);
  });

  it("marks every message of the thread read", async () => {
    const { threadId } = await seedThread(2);
    await markThreadRead({ threadId });
    const rows = await db.query.messages.findMany({ where: eq(messages.threadId, threadId) });
    expect(rows.every((m) => m.isRead)).toBe(true);
  });

  it("moves every message of the thread from one label to Archive", async () => {
    const [inbox] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
    const [archive] = await db.insert(labels).values({ name: "Archive", isSystem: true }).returning();
    const { threadId, messageIds } = await seedThread(2);
    await db.insert(messageLabels).values(messageIds.map((messageId) => ({ messageId, labelId: inbox!.id })));

    await moveThread({ threadId, fromLabelId: inbox!.id, to: "Archive" });

    const inInbox = await db.query.messageLabels.findMany({ where: eq(messageLabels.labelId, inbox!.id) });
    const inArchive = await db.query.messageLabels.findMany({ where: eq(messageLabels.labelId, archive!.id) });
    expect(inInbox).toHaveLength(0);
    expect(inArchive).toHaveLength(2);
  });

  it("rejects a target that is not Archive or Trash", async () => {
    const { threadId } = await seedThread(1);
    await expect(
      moveThread({ threadId, fromLabelId: threadId, to: "Inbox" }),
    ).rejects.toThrow();
  });

  it("refuses without a verified session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null as never);
    const { threadId } = await seedThread(1);
    await expect(markThreadRead({ threadId })).rejects.toThrow("unauthorized");
  });
});
