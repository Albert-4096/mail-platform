import { describe, it, expect, vi, beforeEach } from "vitest";
import { Webhook } from "svix";

// vi.mock factories are hoisted above top-level const declarations in this file, so the
// mock they reference must be created via vi.hoisted (same pattern as ingest.test.ts).
const processInboundEmailMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mail/ingest", () => ({ processInboundEmail: processInboundEmailMock }));

import { POST } from "./route";
import { db } from "@/db/client";
import { webhookEvents } from "@/db/schema";
import { eq } from "drizzle-orm";

const secret = "whsec_" + Buffer.from("test-secret-32-bytes-long-000000").toString("base64");

const validInboundData = {
  email_id: "e1",
  message_id: "<a@example.com>",
  from: "friend@example.com",
  to: ["me@example.com"],
  subject: "Hi",
  created_at: "2026-01-01T00:00:00Z",
};

function signedRequest(body: unknown, id = "msg_" + Math.random().toString(36).slice(2), signWith = secret) {
  const wh = new Webhook(signWith);
  const payload = JSON.stringify(body);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = wh.sign(id, new Date(Number(timestamp) * 1000), payload);
  return new Request("https://localhost/api/webhooks/resend", {
    method: "POST",
    body: payload,
    headers: {
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": signature,
    },
  });
}

describe("POST /api/webhooks/resend", () => {
  beforeEach(async () => {
    process.env.RESEND_WEBHOOK_SECRET = secret;
    // route.ts awaits/`.catch`s the return value of processInboundEmail, so the mock must
    // resolve like the real (async) function rather than returning undefined.
    processInboundEmailMock.mockReset().mockResolvedValue(undefined);
    // Clean up webhook events from previous test runs to ensure test isolation
    // (the shared dev DB persists data across runs, so we must explicitly delete)
    await db.delete(webhookEvents);
  });

  it("accepts a validly signed email.received event and processes it", async () => {
    const req = signedRequest({ type: "email.received", data: validInboundData });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(processInboundEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({ email_id: "e1", message_id: "<a@example.com>" }),
      "main",
    );
  });

  it("reads mail signed with the second secret from the second account", async () => {
    const extra = "whsec_" + Buffer.from("second-secret-32-bytes-long-0000").toString("base64");
    const body = { type: "email.received", data: validInboundData };
    expect((await POST(signedRequest(body, undefined, extra))).status).toBe(401);
    process.env.RESEND_EXTRA_WEBHOOK_SECRET = extra;
    try {
      expect((await POST(signedRequest(body, undefined, extra))).status).toBe(200);
    } finally {
      delete process.env.RESEND_EXTRA_WEBHOOK_SECRET;
    }
    expect(processInboundEmailMock).toHaveBeenCalledWith(expect.objectContaining({ email_id: "e1" }), "extra");
  });

  it("rejects a malformed email.received payload with 400 and does not process or record it", async () => {
    const id = "msg_malformed_test";
    const req = signedRequest({ type: "email.received", data: { email_id: "e1" } }, id);
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(processInboundEmailMock).not.toHaveBeenCalled();
    const stored = await db.query.webhookEvents.findFirst({ where: eq(webhookEvents.resendEventId, id) });
    expect(stored).toBeUndefined();
  });

  it("rejects an invalid signature with 401 and does not process it", async () => {
    const req = new Request("https://localhost/api/webhooks/resend", {
      method: "POST",
      body: JSON.stringify({ type: "email.received", data: {} }),
      headers: { "svix-id": "msg_x", "svix-timestamp": String(Math.floor(Date.now() / 1000)), "svix-signature": "v1,bogus" },
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(processInboundEmailMock).not.toHaveBeenCalled();
  });

  it("is idempotent on a replayed svix-id", async () => {
    const id = "msg_replay_test";
    const body = { type: "email.received", data: { ...validInboundData, email_id: "e2", message_id: "<b@example.com>" } };

    const first = await POST(signedRequest(body, id));
    expect(first.status).toBe(200);
    processInboundEmailMock.mockClear();

    const second = await POST(signedRequest(body, id));
    expect(second.status).toBe(200);
    expect(processInboundEmailMock).not.toHaveBeenCalled();

    const stored = await db.query.webhookEvents.findFirst({ where: eq(webhookEvents.resendEventId, id) });
    expect(stored).toBeTruthy();
  });

  // Regression test: the dedup check is a SELECT followed by an INSERT, so two requests
  // for the same svix-id can both pass the SELECT before either INSERT commits. The DB's
  // unique constraint on resendEventId stops a double-insert, but the loser must still get
  // a clean 200 (not an uncaught unique-violation error) and must not process twice.
  it("handles a genuinely concurrent replay without erroring and without double-processing", async () => {
    const id = "msg_concurrent_test";
    const body = { type: "email.received", data: { ...validInboundData, email_id: "e3", message_id: "<c@example.com>" } };

    const [first, second] = await Promise.all([
      POST(signedRequest(body, id)),
      POST(signedRequest(body, id)),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(processInboundEmailMock).toHaveBeenCalledTimes(1);
  });
});
