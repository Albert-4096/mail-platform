import { sendNotification } from "web-push";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { pushSubscriptions } from "@/db/schema";

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

/** Sends to every device of one user and returns how many accepted it. */
export async function sendPush(userId: string, payload: PushPayload): Promise<number> {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, NEXT_PUBLIC_APP_URL } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !NEXT_PUBLIC_APP_URL) return 0;

  const subscriptions = await db.query.pushSubscriptions.findMany({ where: eq(pushSubscriptions.userId, userId) });
  const results = await Promise.all(subscriptions.map(async (s) => {
    try {
      await sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        {
          vapidDetails: { subject: NEXT_PUBLIC_APP_URL, publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY },
          timeout: 10_000,
        },
      );
      return true;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      // The browser dropped this subscription (app removed, permission revoked).
      if (status === 404 || status === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, s.endpoint));
      } else {
        console.error("web push failed", err);
      }
      return false;
    }
  }));
  return results.filter(Boolean).length;
}
