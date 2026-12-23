"use server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireVerifiedSession } from "@/lib/require-session";
import { db } from "@/db/client";
import { pushSubscriptions } from "@/db/schema";

export async function getPushPublicKey(): Promise<string | null> {
  await requireVerifiedSession();
  return process.env.VAPID_PUBLIC_KEY || null;
}

const SubscriptionInput = z.object({
  endpoint: z.string().url().startsWith("https://"),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

export async function savePushSubscription(input: unknown): Promise<void> {
  const { user } = await requireVerifiedSession();
  const { endpoint, keys } = SubscriptionInput.parse(input);
  const values = { endpoint, userId: user.id, p256dh: keys.p256dh, auth: keys.auth };
  // One device has one endpoint, so a new sign-in on it takes the subscription over.
  await db.insert(pushSubscriptions).values(values).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
}

export async function deletePushSubscription(input: unknown): Promise<void> {
  const { user } = await requireVerifiedSession();
  const endpoint = z.string().parse(input);
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, user.id)));
}
