import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } }) } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

import { auth } from "@/lib/auth";
import { createLabel, deleteLabel, addLabelToMessage, removeLabelFromMessage } from "./labels";
import { db } from "@/db/client";
import { seedUsers } from "@/test/seed-users";
import { labels, messages, threads, messageLabels } from "@/db/schema";
import { eq, and } from "drizzle-orm";

describe("label actions", () => {
  beforeEach(async () => {
    await seedUsers("admin");
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } } as never);
    await db.delete(labels);
  });

  it("creates a non-system label", async () => {
    const result = await createLabel({ name: "Work" });
    expect(result.name).toBe("Work");
    const stored = await db.query.labels.findFirst({ where: eq(labels.id, result.id) });
    expect(stored?.isSystem).toBe(false);
  });

  it("rejects a payload with an unknown field", async () => {
    await expect(createLabel({ name: "Work", evil: true })).rejects.toThrow();
  });

  it("deletes a non-system label", async () => {
    const created = await createLabel({ name: "Temp" });
    await deleteLabel({ labelId: created.id });
    const stored = await db.query.labels.findFirst({ where: eq(labels.id, created.id) });
    expect(stored).toBeUndefined();
  });

  it("refuses to delete a system label", async () => {
    const [system] = await db.insert(labels).values({ name: "Inbox", isSystem: true }).returning();
    await expect(deleteLabel({ labelId: system!.id })).rejects.toThrow("system_label_immutable");
  });

  it("adds and removes a label on a message, idempotently on add", async () => {
    const label = await createLabel({ name: "Starred" });
    const [thread] = await db.insert(threads).values({ userId: "admin", subject: "Test" }).returning();
    const [message] = await db.insert(messages).values({
      threadId: thread!.id, direction: "inbound", fromAddress: "a@example.com",
      toAddresses: [], ccAddresses: [], subject: "Test", bodyHtml: "", bodyText: "",
      snippet: "", status: "received", messageIdHeader: "<x@example.com>",
    }).returning();

    await addLabelToMessage({ messageId: message!.id, labelId: label.id });
    await addLabelToMessage({ messageId: message!.id, labelId: label.id });
    const afterAdd = await db.query.messageLabels.findMany({
      where: and(eq(messageLabels.messageId, message!.id), eq(messageLabels.labelId, label.id)),
    });
    expect(afterAdd).toHaveLength(1);

    await removeLabelFromMessage({ messageId: message!.id, labelId: label.id });
    const afterRemove = await db.query.messageLabels.findMany({
      where: and(eq(messageLabels.messageId, message!.id), eq(messageLabels.labelId, label.id)),
    });
    expect(afterRemove).toHaveLength(0);
  });

  it("rejects when there is no session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    await expect(createLabel({ name: "Work" })).rejects.toThrow("unauthorized");
  });

  it("rejects when the session exists but TOTP is not verified", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: false } } as never);
    await expect(createLabel({ name: "Work" })).rejects.toThrow("unauthorized");
  });
});
