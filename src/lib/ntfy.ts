export interface NtfyNotification {
  message: string;
  title?: string;
  tags?: string[];
  click?: string;
}

// Fire-and-forget by design: a push notification is a nice-to-have, never a
// reason to fail mail ingestion. Callers should not await this in a way that
// blocks the caller's own success path — see processInboundEmail's usage.
export async function sendNtfyNotification(notification: NtfyNotification): Promise<void> {
  const baseUrl = process.env.NTFY_URL;
  const topic = process.env.NTFY_TOPIC;
  if (!baseUrl || !topic) return;

  const headers: Record<string, string> = { "Content-Type": "text/plain; charset=utf-8" };
  if (process.env.NTFY_TOKEN) headers["Authorization"] = `Bearer ${process.env.NTFY_TOKEN}`;
  if (notification.title) headers["Title"] = notification.title;
  if (notification.tags?.length) headers["Tags"] = notification.tags.join(",");
  if (notification.click) headers["Click"] = notification.click;

  const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/${topic}`, {
    method: "POST",
    headers,
    body: notification.message,
  });

  if (!response.ok) {
    throw new Error(`ntfy notification failed: HTTP ${response.status}`);
  }
}
