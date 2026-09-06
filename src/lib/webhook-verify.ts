import { Webhook } from "svix";

export interface VerifyResult {
  valid: boolean;
  payload?: unknown;
  reason?: string;
}

export interface SvixHeaders {
  "svix-id": string;
  "svix-timestamp": string;
  "svix-signature": string;
}

const MAX_AGE_SECONDS = 60 * 5;

export function verifyResendWebhook(rawBody: string, headers: SvixHeaders, secret: string): VerifyResult {
  const timestamp = Number(headers["svix-timestamp"]);
  const ageSeconds = Math.abs(Date.now() / 1000 - timestamp);
  if (!Number.isFinite(timestamp) || ageSeconds > MAX_AGE_SECONDS) {
    return { valid: false, reason: "stale_or_invalid_timestamp" };
  }

  const wh = new Webhook(secret);
  try {
    wh.verify(rawBody, headers);
    return { valid: true, payload: JSON.parse(rawBody) };
  } catch {
    return { valid: false, reason: "signature_mismatch" };
  }
}
