"use server";
import { z } from "zod";
import { headers } from "next/headers";
import { eq, and } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { labels, messageLabels } from "@/db/schema";
import { assertLabelMutable } from "@/lib/mail/labels";

const CreateLabelInput = z.object({ name: z.string().min(1).max(100) }).strict();

export async function createLabel(input: unknown): Promise<{ id: string; name: string }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = CreateLabelInput.parse(input);

  const [label] = await db.insert(labels).values({ name: parsed.name, isSystem: false }).returning();
  return { id: label!.id, name: label!.name };
}

const DeleteLabelInput = z.object({ labelId: z.string().uuid() }).strict();

export async function deleteLabel(input: unknown): Promise<void> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = DeleteLabelInput.parse(input);

  const label = await db.query.labels.findFirst({ where: eq(labels.id, parsed.labelId) });
  if (!label) throw new Error("label_not_found");
  assertLabelMutable(label);

  await db.delete(labels).where(eq(labels.id, parsed.labelId));
}

const MessageLabelInput = z.object({
  messageId: z.string().uuid(),
  labelId: z.string().uuid(),
}).strict();

export async function addLabelToMessage(input: unknown): Promise<void> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = MessageLabelInput.parse(input);

  const existing = await db.query.messageLabels.findFirst({
    where: and(eq(messageLabels.messageId, parsed.messageId), eq(messageLabels.labelId, parsed.labelId)),
  });
  if (existing) return;

  await db.insert(messageLabels).values(parsed);
}

export async function removeLabelFromMessage(input: unknown): Promise<void> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = MessageLabelInput.parse(input);

  await db.delete(messageLabels).where(
    and(eq(messageLabels.messageId, parsed.messageId), eq(messageLabels.labelId, parsed.labelId)),
  );
}
