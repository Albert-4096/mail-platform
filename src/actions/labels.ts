"use server";
import { z } from "zod";
import { eq, and, isNull, or } from "drizzle-orm";
import { requireVerifiedSession } from "@/lib/require-session";
import { db } from "@/db/client";
import { labels, messageLabels, messages } from "@/db/schema";
import { assertLabelMutable } from "@/lib/mail/labels";

const CreateLabelInput = z.object({ name: z.string().min(1).max(100) }).strict();

export async function createLabel(input: unknown): Promise<{ id: string; name: string }> {
  const { user } = await requireVerifiedSession();
  const parsed = CreateLabelInput.parse(input);

  const [label] = await db.insert(labels).values({ userId: user.id, name: parsed.name, isSystem: false }).returning();
  return { id: label!.id, name: label!.name };
}

const visibleTo = (userId: string) => or(isNull(labels.userId), eq(labels.userId, userId));

const DeleteLabelInput = z.object({ labelId: z.string().uuid() }).strict();

export async function deleteLabel(input: unknown): Promise<void> {
  const { user } = await requireVerifiedSession();
  const parsed = DeleteLabelInput.parse(input);

  const label = await db.query.labels.findFirst({ where: and(eq(labels.id, parsed.labelId), visibleTo(user.id)) });
  if (!label) throw new Error("label_not_found");
  assertLabelMutable(label);

  await db.delete(labels).where(eq(labels.id, parsed.labelId));
}

const MessageLabelInput = z.object({
  messageId: z.string().uuid(),
  labelId: z.string().uuid(),
}).strict();

async function assertOwnMessageAndLabel(userId: string, input: z.infer<typeof MessageLabelInput>): Promise<void> {
  const [message, label] = await Promise.all([
    db.query.messages.findFirst({
      where: eq(messages.id, input.messageId),
      columns: {},
      with: { thread: { columns: { userId: true } } },
    }),
    db.query.labels.findFirst({ where: and(eq(labels.id, input.labelId), visibleTo(userId)) }),
  ]);
  if (message?.thread.userId !== userId) throw new Error("message_not_found");
  if (!label) throw new Error("label_not_found");
}

export async function addLabelToMessage(input: unknown): Promise<void> {
  const { user } = await requireVerifiedSession();
  const parsed = MessageLabelInput.parse(input);
  await assertOwnMessageAndLabel(user.id, parsed);

  const existing = await db.query.messageLabels.findFirst({
    where: and(eq(messageLabels.messageId, parsed.messageId), eq(messageLabels.labelId, parsed.labelId)),
  });
  if (existing) return;

  await db.insert(messageLabels).values(parsed);
}

export async function removeLabelFromMessage(input: unknown): Promise<void> {
  const { user } = await requireVerifiedSession();
  const parsed = MessageLabelInput.parse(input);
  await assertOwnMessageAndLabel(user.id, parsed);

  await db.delete(messageLabels).where(
    and(eq(messageLabels.messageId, parsed.messageId), eq(messageLabels.labelId, parsed.labelId)),
  );
}
