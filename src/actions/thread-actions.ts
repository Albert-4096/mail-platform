"use server";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { requireVerifiedSession } from "@/lib/require-session";
import { db } from "@/db/client";
import { labels, messages, messageLabels, threads } from "@/db/schema";

async function assertOwnThread(userId: string, threadId: string): Promise<void> {
  const thread = await db.query.threads.findFirst({
    where: and(eq(threads.id, threadId), eq(threads.userId, userId)),
    columns: { id: true },
  });
  if (!thread) throw new Error("thread_not_found");
}

const MarkThreadReadInput = z.object({ threadId: z.string().uuid() }).strict();

export async function markThreadRead(input: unknown): Promise<void> {
  const { user } = await requireVerifiedSession();
  const { threadId } = MarkThreadReadInput.parse(input);
  await assertOwnThread(user.id, threadId);

  await db.update(messages).set({ isRead: true }).where(eq(messages.threadId, threadId));
}

// Moves every message of a thread out of one label and into a system folder
// (Archive or Trash), the way a mail client moves a whole conversation.
const MoveThreadInput = z.object({
  threadId: z.string().uuid(),
  fromLabelId: z.string().uuid(),
  to: z.enum(["Archive", "Trash"]),
}).strict();

export async function moveThread(input: unknown): Promise<void> {
  const { user } = await requireVerifiedSession();
  const { threadId, fromLabelId, to } = MoveThreadInput.parse(input);
  await assertOwnThread(user.id, threadId);

  const target = await db.query.labels.findFirst({ where: and(eq(labels.name, to), eq(labels.isSystem, true)) });
  if (!target) throw new Error("label_not_found");

  const rows = await db.query.messages.findMany({
    where: eq(messages.threadId, threadId),
    columns: { id: true },
  });
  const messageIds = rows.map((r) => r.id);
  if (messageIds.length === 0) throw new Error("thread_not_found");

  await db.transaction(async (tx) => {
    await tx.delete(messageLabels).where(
      and(eq(messageLabels.labelId, fromLabelId), inArray(messageLabels.messageId, messageIds)),
    );
    await tx.insert(messageLabels)
      .values(messageIds.map((messageId) => ({ messageId, labelId: target.id })))
      .onConflictDoNothing();
  });
}
