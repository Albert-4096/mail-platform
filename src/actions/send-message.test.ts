import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } }) } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

const sendEmailWithRetryMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/resend", () => ({ sendEmailWithRetry: sendEmailWithRetryMock }));

import { auth } from "@/lib/auth";
import { sendMessage } from "./send-message";
import { db } from "@/db/client";
import { seedUsers } from "@/test/seed-users";
import { domains, addresses, messages } from "@/db/schema";
import { eq } from "drizzle-orm";

describe("sendMessage", () => {
  let addressId: string;

  beforeEach(async () => {
    await seedUsers("admin");
    sendEmailWithRetryMock.mockReset();
    sendEmailWithRetryMock.mockResolvedValue({ id: "resend-abc" });
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } } as never);

    // Clear domains (cascades to addresses) so re-running this suite against
    // the shared dev Postgres instance doesn't hit the hostname unique constraint.
    await db.delete(domains);

    const [domain] = await db.insert(domains).values({ hostname: "m.a1024.dev", displayName: "Test" }).returning();
    const [address] = await db.insert(addresses).values({
      domainId: domain!.id, localPart: "hello", displayName: "Hello", isDefault: true,
    }).returning();
    addressId = address!.id;
  });

  it("persists a sent message and returns its ids", async () => {
    const result = await sendMessage({
      addressId,
      to: "friend@example.com",
      subject: "Hi there",
      bodyHtml: "<p>Hi</p>",
      bodyText: "Hi",
      attachments: [],
    });

    expect(result.threadId).toBeTruthy();
    expect(result.messageId).toBeTruthy();
    expect(sendEmailWithRetryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["friend@example.com"],
        headers: expect.objectContaining({ "Message-Id": expect.stringMatching(/^<.+@m\.a1024\.dev>$/) }),
      }),
    );

    const persisted = await db.query.messages.findFirst({ where: eq(messages.id, result.messageId) });
    expect(persisted?.status).toBe("sent");
    expect(persisted?.resendId).toBe("resend-abc");
    expect(persisted?.threadId).toBe(result.threadId);
  });

  it("rejects a payload with an unknown field", async () => {
    await expect(
      sendMessage({ addressId, to: "friend@example.com", subject: "Hi", bodyHtml: "", bodyText: "", attachments: [], evil: true }),
    ).rejects.toThrow();
  });

  it("rejects an attachment with an unknown field", async () => {
    await expect(
      sendMessage({
        addressId, to: "friend@example.com", subject: "Hi", bodyHtml: "", bodyText: "",
        attachments: [{ filename: "test.txt", contentType: "text/plain", content: "dGVzdA==", evil: true }],
      }),
    ).rejects.toThrow();
  });

  it("rejects attachments over the 40MB cap", async () => {
    const bigContent = Buffer.alloc(41 * 1024 * 1024).toString("base64");
    await expect(
      sendMessage({
        addressId, to: "friend@example.com", subject: "Hi", bodyHtml: "", bodyText: "",
        attachments: [{ filename: "big.bin", contentType: "application/octet-stream", content: bigContent }],
      }),
    ).rejects.toThrow("attachments_too_large");
  });

  it("rejects attachments whose base64-encoded size exceeds 40MB even though the raw/decoded payload is under 40MB", async () => {
    // 35MB of raw bytes decodes under the 40MB cap, but base64 inflates it by ~4/3
    // to ~46.7MB — the cap must be enforced against the encoded string actually
    // sent to Resend, not the decoded byte count.
    const rawUnderCapContent = Buffer.alloc(35 * 1024 * 1024).toString("base64");
    await expect(
      sendMessage({
        addressId, to: "friend@example.com", subject: "Hi", bodyHtml: "", bodyText: "",
        attachments: [{ filename: "big.bin", contentType: "application/octet-stream", content: rawUnderCapContent }],
      }),
    ).rejects.toThrow("attachments_too_large");
  });

  it("rejects when there is no session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    await expect(
      sendMessage({ addressId, to: "friend@example.com", subject: "Hi", bodyHtml: "", bodyText: "", attachments: [] }),
    ).rejects.toThrow("unauthorized");
  });

  it("rejects when the session exists but TOTP is not verified", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: false } } as never);
    await expect(
      sendMessage({ addressId, to: "friend@example.com", subject: "Hi", bodyHtml: "", bodyText: "", attachments: [] }),
    ).rejects.toThrow("unauthorized");
  });
});
