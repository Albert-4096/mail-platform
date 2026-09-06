import { describe, it, expect } from "vitest";
import { Webhook } from "svix";
import { verifyResendWebhook } from "./webhook-verify";

describe("verifyResendWebhook", () => {
  const secret = "whsec_" + Buffer.from("test-secret-32-bytes-long-000000").toString("base64");

  it("accepts a validly signed, fresh payload", () => {
    const wh = new Webhook(secret);
    const payload = JSON.stringify({ type: "email.received", data: { message_id: "<a@example.com>" } });
    const id = "msg_test";
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = wh.sign(id, new Date(Number(timestamp) * 1000), payload);

    const result = verifyResendWebhook(
      payload,
      { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": signature },
      secret,
    );
    expect(result.valid).toBe(true);
  });

  it("returns the verified payload as parsed JSON", () => {
    const wh = new Webhook(secret);
    const payload = JSON.stringify({ type: "email.received", data: { message_id: "<a@example.com>" } });
    const id = "msg_test";
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = wh.sign(id, new Date(Number(timestamp) * 1000), payload);

    const result = verifyResendWebhook(
      payload,
      { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": signature },
      secret,
    );
    expect(result.payload).toEqual({ type: "email.received", data: { message_id: "<a@example.com>" } });
  });

  it("rejects a payload with a tampered signature", () => {
    const result = verifyResendWebhook(
      JSON.stringify({ type: "email.received" }),
      { "svix-id": "msg_test", "svix-timestamp": Math.floor(Date.now() / 1000).toString(), "svix-signature": "v1,bogus" },
      secret,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("signature_mismatch");
  });

  it("rejects a stale timestamp even with a real signature", () => {
    const wh = new Webhook(secret);
    const payload = JSON.stringify({ type: "email.received" });
    const id = "msg_test";
    const staleDate = new Date(Date.now() - 10 * 60 * 1000);
    const timestamp = Math.floor(staleDate.getTime() / 1000).toString();
    const signature = wh.sign(id, staleDate, payload);

    const result = verifyResendWebhook(
      payload,
      { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": signature },
      secret,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("stale_or_invalid_timestamp");
  });
});
