import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

import { auth } from "@/lib/auth";
import { getAddresses, getLabels, getThreadsForLabel, getThreadWithMessages } from "./mail-queries";
import { db } from "@/db/client";
import { seedUsers } from "@/test/seed-users";
import { eq } from "drizzle-orm";
import { domains, addresses, labels, threads, messages, messageLabels, attachments } from "@/db/schema";

describe("mail-queries", () => {
  beforeEach(async () => {
    await seedUsers("admin");
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } } as never);

    // Clear in FK-dependency order so re-running this suite against the shared dev
    // Postgres instance doesn't hit unique constraints (messageIdHeader, hostname).
    await db.delete(threads); // cascades messages, which cascades messageLabels
    await db.delete(labels);
    await db.delete(domains); // cascades addresses
  });

  describe("getAddresses", () => {
    it("returns every address joined with its domain's hostname", async () => {
      const [domain] = await db.insert(domains).values({ hostname: "m.a1024.dev", displayName: "Test" }).returning();
      const [a1] = await db.insert(addresses).values({
        domainId: domain!.id, localPart: "hello", displayName: "Hello", isDefault: true,
      }).returning();
      const [a2] = await db.insert(addresses).values({
        domainId: domain!.id, localPart: "sales", displayName: "Sales", isDefault: false,
      }).returning();

      const result = await getAddresses();

      expect(result).toHaveLength(2);
      expect(result).toEqual(expect.arrayContaining([
        { id: a1!.id, localPart: "hello", hostname: "m.a1024.dev", displayName: "Hello", isDefault: true, canSend: true },
        { id: a2!.id, localPart: "sales", hostname: "m.a1024.dev", displayName: "Sales", isDefault: false, canSend: true },
      ]));
    });

    it("rejects when there is no session", async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null);
      await expect(getAddresses()).rejects.toThrow("unauthorized");
    });

    it("rejects when the session exists but TOTP is not verified", async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: false } } as never);
      await expect(getAddresses()).rejects.toThrow("unauthorized");
    });
  });

  describe("getLabels", () => {
    it("returns every label", async () => {
      const [inbox] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
      const [work] = await db.insert(labels).values({ name: "Work", isSystem: false }).returning();

      const result = await getLabels();

      expect(result).toEqual(expect.arrayContaining([
        { id: inbox!.id, name: "Inbox", isSystem: true },
        { id: work!.id, name: "Work", isSystem: false },
      ]));
    });

    it("rejects when there is no session", async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null);
      await expect(getLabels()).rejects.toThrow("unauthorized");
    });
  });

  describe("getThreadsForLabel", () => {
    it("returns only threads carrying the label, with snippet from the most recent message and isUnread set", async () => {
      const [label] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
      const [otherLabel] = await db.insert(labels).values({ name: "Archive", isSystem: true }).returning();

      const [thread] = await db.insert(threads).values({ userId: "admin", subject: "Hello" }).returning();
      await db.insert(messages).values({
        threadId: thread!.id, direction: "inbound", fromAddress: "a@example.com",
        toAddresses: [], ccAddresses: [], subject: "Hello", bodyHtml: "", bodyText: "First",
        snippet: "First", status: "received", messageIdHeader: "<older@example.com>", isRead: true,
      });
      const [newer] = await db.insert(messages).values({
        threadId: thread!.id, direction: "inbound", fromAddress: "a@example.com",
        toAddresses: [], ccAddresses: [], subject: "Hello", bodyHtml: "", bodyText: "Second",
        snippet: "Second", status: "received", messageIdHeader: "<newer@example.com>", isRead: false,
      }).returning();
      await db.insert(messageLabels).values({ messageId: newer!.id, labelId: label!.id });

      // A thread carrying only a different label must not show up in this label's list.
      const [otherThread] = await db.insert(threads).values({ userId: "admin", subject: "Not this one" }).returning();
      const [otherMsg] = await db.insert(messages).values({
        threadId: otherThread!.id, direction: "inbound", fromAddress: "a@example.com",
        toAddresses: [], ccAddresses: [], subject: "Not this one", bodyHtml: "", bodyText: "X",
        snippet: "X", status: "received", messageIdHeader: "<other@example.com>",
      }).returning();
      await db.insert(messageLabels).values({ messageId: otherMsg!.id, labelId: otherLabel!.id });

      const result = await getThreadsForLabel({ labelId: label!.id });

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        id: thread!.id,
        subject: "Hello",
        snippet: "Second",
        isUnread: true,
        correspondent: "a@example.com",
        ownAddress: "",
        messageCount: 2,
      });
      expect(typeof result[0]!.lastMessageAt).toBe("string");
    });

    it("never counts an unread outbound message as unread, and names the owned recipient", async () => {
      await db.insert(domains).values({ hostname: "m.a1024.dev", displayName: "Test" });
      const [label] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
      const [thread] = await db.insert(threads).values({ userId: "admin", subject: "Hi" }).returning();
      const [inbound] = await db.insert(messages).values({
        threadId: thread!.id, direction: "inbound", fromAddress: "a@example.com",
        toAddresses: ["friend@other.example"], ccAddresses: ["Me <hello@m.a1024.dev>"], subject: "Hi", bodyHtml: "", bodyText: "",
        snippet: "", status: "received", messageIdHeader: "<in@example.com>", isRead: true,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      }).returning();
      const [outbound] = await db.insert(messages).values({
        threadId: thread!.id, direction: "outbound", fromAddress: "Me <hello@m.a1024.dev>",
        toAddresses: ["a@example.com"], ccAddresses: [], subject: "Re: Hi", bodyHtml: "", bodyText: "",
        snippet: "", status: "sent", messageIdHeader: "<out@example.com>", isRead: false,
        createdAt: new Date("2026-01-01T00:01:00Z"),
      }).returning();
      await db.insert(messageLabels).values([
        { messageId: inbound!.id, labelId: label!.id },
        { messageId: outbound!.id, labelId: label!.id },
      ]);

      const [summary] = await getThreadsForLabel({ labelId: label!.id });
      expect(summary).toMatchObject({ isUnread: false, correspondent: "a@example.com", ownAddress: "Me <hello@m.a1024.dev>" });

      await db.delete(messages).where(eq(messages.id, outbound!.id));
      const [inboundOnly] = await getThreadsForLabel({ labelId: label!.id });
      expect(inboundOnly!.ownAddress).toBe("Me <hello@m.a1024.dev>");
    });

    it("rejects a non-uuid labelId", async () => {
      await expect(getThreadsForLabel({ labelId: "not-a-uuid" })).rejects.toThrow();
    });

    it("rejects a payload with an unknown field", async () => {
      const [label] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
      await expect(getThreadsForLabel({ labelId: label!.id, evil: true })).rejects.toThrow();
    });

    it("rejects when there is no session", async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null);
      const [label] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
      await expect(getThreadsForLabel({ labelId: label!.id })).rejects.toThrow("unauthorized");
    });

    it("filters to threads naming the given address in from/to/cc", async () => {
      const [label] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
      const [domain] = await db.insert(domains).values({ hostname: "alberyt.xyz", displayName: "Alberyt" }).returning();
      const [address] = await db.insert(addresses).values({
        domainId: domain!.id, localPart: "albert", displayName: "Albert",
      }).returning();

      const [matching] = await db.insert(threads).values({ userId: "admin", subject: "To albert" }).returning();
      const [matchingMsg] = await db.insert(messages).values({
        threadId: matching!.id, direction: "inbound", fromAddress: "a@example.com",
        toAddresses: ["albert@alberyt.xyz"], ccAddresses: [], subject: "To albert", bodyHtml: "", bodyText: "",
        snippet: "", status: "received", messageIdHeader: "<m1@example.com>",
      }).returning();
      await db.insert(messageLabels).values({ messageId: matchingMsg!.id, labelId: label!.id });

      const [other] = await db.insert(threads).values({ userId: "admin", subject: "To admin" }).returning();
      const [otherMsg] = await db.insert(messages).values({
        threadId: other!.id, direction: "inbound", fromAddress: "a@example.com",
        toAddresses: ["admin@alberyt.xyz"], ccAddresses: [], subject: "To admin", bodyHtml: "", bodyText: "",
        snippet: "", status: "received", messageIdHeader: "<m2@example.com>",
      }).returning();
      await db.insert(messageLabels).values({ messageId: otherMsg!.id, labelId: label!.id });

      const result = await getThreadsForLabel({
        labelId: label!.id,
        addressFilter: { type: "address", addressId: address!.id },
      });

      expect(result).toEqual([expect.objectContaining({ id: matching!.id })]);
    });

    it("filters to unassigned catch-all mail for a known domain with no matching address", async () => {
      const [label] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
      const [domain] = await db.insert(domains).values({ hostname: "alberyt.xyz", displayName: "Alberyt" }).returning();
      await db.insert(addresses).values({ domainId: domain!.id, localPart: "albert", displayName: "Albert" });

      const [unassigned] = await db.insert(threads).values({ userId: "admin", subject: "Catch-all" }).returning();
      const [unassignedMsg] = await db.insert(messages).values({
        threadId: unassigned!.id, direction: "inbound", fromAddress: "a@example.com",
        toAddresses: ["random12345@alberyt.xyz"], ccAddresses: [], subject: "Catch-all", bodyHtml: "", bodyText: "",
        snippet: "", status: "received", messageIdHeader: "<m3@example.com>",
      }).returning();
      await db.insert(messageLabels).values({ messageId: unassignedMsg!.id, labelId: label!.id });

      const [known] = await db.insert(threads).values({ userId: "admin", subject: "Known" }).returning();
      const [knownMsg] = await db.insert(messages).values({
        threadId: known!.id, direction: "inbound", fromAddress: "a@example.com",
        toAddresses: ["albert@alberyt.xyz"], ccAddresses: [], subject: "Known", bodyHtml: "", bodyText: "",
        snippet: "", status: "received", messageIdHeader: "<m4@example.com>",
      }).returning();
      await db.insert(messageLabels).values({ messageId: knownMsg!.id, labelId: label!.id });

      const result = await getThreadsForLabel({ labelId: label!.id, addressFilter: { type: "unassigned" } });

      expect(result).toEqual([expect.objectContaining({ id: unassigned!.id })]);
    });
  });

  describe("getThreadWithMessages", () => {
    it("returns the thread's messages in chronological order", async () => {
      const [thread] = await db.insert(threads).values({ userId: "admin", subject: "Chrono" }).returning();
      const [first] = await db.insert(messages).values({
        threadId: thread!.id, direction: "inbound", fromAddress: "a@example.com",
        toAddresses: [], ccAddresses: [], subject: "Chrono", bodyHtml: "<p>1</p>", bodyText: "1",
        snippet: "1", status: "received", messageIdHeader: "<first@example.com>",
        createdAt: new Date("2026-01-01T00:00:00Z"),
      }).returning();
      const [second] = await db.insert(messages).values({
        threadId: thread!.id, direction: "outbound", fromAddress: "me@m.a1024.dev",
        toAddresses: ["a@example.com"], ccAddresses: [], subject: "Chrono", bodyHtml: "<p>2</p>", bodyText: "2",
        snippet: "2", status: "sent", messageIdHeader: "<second@example.com>",
        createdAt: new Date("2026-01-02T00:00:00Z"),
      }).returning();

      const [attachment] = await db.insert(attachments).values({
        messageId: first!.id, filename: "invoice.pdf", contentType: "application/pdf",
        sizeBytes: 100, storagePath: "x/invoice.pdf",
      }).returning();

      const result = await getThreadWithMessages({ threadId: thread!.id });

      expect(result.id).toBe(thread!.id);
      expect(result.messages.map((m) => m.id)).toEqual([first!.id, second!.id]);
      expect(result.messages[1]).toMatchObject({ bodyHtml: "<p>2</p>", direction: "outbound" });
      expect(result.messages[0]!.attachments).toEqual([{ id: attachment!.id, filename: "invoice.pdf" }]);
      expect(result.messages[1]!.attachments).toEqual([]);
    });

    it("rejects a non-uuid threadId", async () => {
      await expect(getThreadWithMessages({ threadId: "not-a-uuid" })).rejects.toThrow();
    });

    it("rejects a payload with an unknown field", async () => {
      const [thread] = await db.insert(threads).values({ userId: "admin", subject: "X" }).returning();
      await expect(getThreadWithMessages({ threadId: thread!.id, evil: true })).rejects.toThrow();
    });

    it("rejects when there is no session", async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null);
      const [thread] = await db.insert(threads).values({ userId: "admin", subject: "X" }).returning();
      await expect(getThreadWithMessages({ threadId: thread!.id })).rejects.toThrow("unauthorized");
    });
  });
});
