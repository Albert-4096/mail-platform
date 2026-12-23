import { describe, it, expect, vi, beforeEach } from "vitest";

const publishMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/events", () => ({ publishEvent: publishMock }));
const ntfyMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/lib/ntfy", () => ({ sendNtfyNotification: ntfyMock }));

import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { addresses, domains, messages, threads } from "@/db/schema";
import { seedUsers } from "@/test/seed-users";
import { POST } from "./route";

const RAW = [
  'From: "Mara Chen" <mara@example.com>',
  "To: Ale <ale@sufana.test>, albert@sufana.test",
  "Subject: =?UTF-8?Q?Bun=C4=83?=",
  "Message-ID: <m1@example.com>",
  "Reply-To: replies@example.com",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="b"',
  "",
  "--b",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "See <https://example.com/x?a=1&b=2>.",
  "--b",
  'Content-Type: text/plain; name="note.txt"',
  'Content-Disposition: attachment; filename="../../note.txt"',
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from("hello").toString("base64"),
  "--b--",
  "",
].join("\r\n");

function deliver(to: string, { raw = RAW, secret = "s3cret" } = {}) {
  return POST(new Request("https://localhost/api/inbound", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "x-envelope-to": to, "x-envelope-from": "mara@example.com" },
    body: raw,
  }));
}

const mailboxOf = (userId: string) =>
  db.query.threads.findMany({ where: eq(threads.userId, userId), with: { messages: { with: { attachments: true } } } });

describe("POST /api/inbound", () => {
  beforeEach(async () => {
    publishMock.mockReset();
    ntfyMock.mockClear();
    process.env.INBOUND_SECRET = "s3cret";
    process.env.ATTACHMENTS_DIR = "./tmp-test-attachments";
    await rm("./tmp-test-attachments", { recursive: true, force: true });
    await seedUsers("albert", "ale");
    await db.delete(domains);
    const [domain] = await db.insert(domains).values({ hostname: "sufana.test", displayName: "S" }).returning();
    await db.insert(addresses).values([
      { domainId: domain!.id, userId: "albert", localPart: "albert", displayName: "Albert" },
      { domainId: domain!.id, userId: "ale", localPart: "ale", displayName: "Ale" },
    ]);
  });

  it("rejects a wrong secret and stores nothing", async () => {
    expect((await deliver("ale@sufana.test", { secret: "nope" })).status).toBe(401);
    expect(await db.query.messages.findMany()).toHaveLength(0);
  });

  it("stores the mail only in the envelope recipient's mailbox", async () => {
    expect((await deliver("Ale@sufana.test")).status).toBe(200);
    expect(await mailboxOf("albert")).toHaveLength(0);
    const [thread] = await mailboxOf("ale");
    expect(thread!.subject).toBe("Bună");
    const message = thread!.messages[0]!;
    expect(message).toMatchObject({
      fromAddress: "Mara Chen <mara@example.com>",
      toAddresses: ["ale@sufana.test", "albert@sufana.test"],
      replyTo: "replies@example.com",
    });
    expect(message.bodyHtml).toContain('href="https://example.com/x?a=1&amp;b=2"');
    expect(message.attachments[0]!.filename).toBe("note.txt");
    const onDisk = await readFile(path.join("./tmp-test-attachments", message.attachments[0]!.storagePath), "utf8");
    expect(onDisk).toBe("hello");
    expect(publishMock).toHaveBeenCalledWith(expect.objectContaining({ userId: "ale" }));
    expect(ntfyMock).not.toHaveBeenCalled(); // the ntfy topic is the admin's
  });

  it("gives each recipient a copy, and ignores a repeated delivery", async () => {
    for (const to of ["ale@sufana.test", "albert@sufana.test", "ale@sufana.test"]) {
      expect((await deliver(to)).status).toBe(200);
    }
    expect((await mailboxOf("ale")).flatMap((t) => t.messages)).toHaveLength(1);
    expect((await mailboxOf("albert")).flatMap((t) => t.messages)).toHaveLength(1);
  });

  it("routes ale+tag@ to ale and an unknown address to the admin", async () => {
    await deliver("ale+shop@sufana.test");
    expect(await mailboxOf("ale")).toHaveLength(1);
    await deliver("info@sufana.test");
    expect(await mailboxOf("albert")).toHaveLength(1);
  });

  it("does not thread into another user's conversation", async () => {
    await deliver("albert@sufana.test");
    const reply = RAW.replace("<m1@example.com>", "<m2@example.com>\r\nIn-Reply-To: <m1@example.com>");
    await deliver("ale@sufana.test", { raw: reply });
    const stored = await db.query.messages.findFirst({
      where: eq(messages.messageIdHeader, "<m2@example.com>"), with: { thread: true },
    });
    expect(stored!.thread.userId).toBe("ale");
  });
});
