import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn() } } }));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));
const sendEmailMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/resend", () => ({ sendEmailWithRetry: sendEmailMock }));

import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { addresses, attachments, domains, labels, messageLabels, messages, threads } from "@/db/schema";
import { seedUsers } from "@/test/seed-users";
import { getAddresses, getLabels, getThreadsForLabel, getThreadWithMessages } from "./mail-queries";
import { markThreadRead, moveThread } from "./thread-actions";
import { addLabelToMessage, createLabel, deleteLabel, removeLabelFromMessage } from "./labels";
import { sendMessage } from "./send-message";
import { replyOrForward } from "./reply-or-forward";
import { createAddress } from "./addresses";
import { createDomain, getDomains } from "./domains";
import { createSignInLink, getPeople, invitePerson } from "./people";
import { GET as getAttachment } from "@/app/api/attachments/[id]/route";

function signInAs(id: string) {
  vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id, twoFactorEnabled: true } } as never);
}

// albert is the admin (oldest account); ale is the second user, who must not
// reach anything of albert's, even by guessing ids.
describe("one user cannot reach another user's mailbox", () => {
  let inboxId: string, albertThread: string, albertMessage: string, albertAttachment: string;
  let albertAddress: string, aleAddress: string, domainId: string;

  beforeEach(async () => {
    sendEmailMock.mockReset().mockResolvedValue({ id: "resend-1" });
    await seedUsers("albert", "ale");
    await db.delete(labels);
    await db.delete(domains);
    const system = await db.insert(labels).values(
      ["Inbox", "Sent", "Archive", "Trash"].map((name) => ({ name, isSystem: true })),
    ).returning();
    inboxId = system[0]!.id;
    const [domain] = await db.insert(domains).values({ hostname: "sufana.test", displayName: "S" }).returning();
    domainId = domain!.id;
    const [a, b] = await db.insert(addresses).values([
      { domainId, userId: "albert", localPart: "albert", displayName: "Albert", isDefault: true },
      { domainId, userId: "ale", localPart: "ale", displayName: "Ale", isDefault: true },
    ]).returning();
    albertAddress = a!.id;
    aleAddress = b!.id;
    const [thread] = await db.insert(threads).values({ userId: "albert", subject: "Secret" }).returning();
    albertThread = thread!.id;
    const [message] = await db.insert(messages).values({
      threadId: albertThread, direction: "inbound", fromAddress: "x@example.com", toAddresses: ["albert@sufana.test"],
      subject: "Secret", bodyText: "secret", status: "received", messageIdHeader: "<s@example.com>",
    }).returning();
    albertMessage = message!.id;
    await db.insert(messageLabels).values({ messageId: albertMessage, labelId: inboxId });
    const [att] = await db.insert(attachments).values({
      messageId: albertMessage, filename: "a.txt", contentType: "text/plain", sizeBytes: 1, storagePath: "x/a.txt",
    }).returning();
    albertAttachment = att!.id;
    signInAs("ale");
  });

  it("lists only the user's own threads and addresses", async () => {
    expect(await getThreadsForLabel({ labelId: inboxId })).toEqual([]);
    expect((await getAddresses()).map((a) => a.localPart)).toEqual(["ale"]);
    signInAs("albert");
    expect(await getThreadsForLabel({ labelId: inboxId })).toHaveLength(1);
  });

  it("refuses to read, mark, move or label another user's thread", async () => {
    await expect(getThreadWithMessages({ threadId: albertThread })).rejects.toThrow("thread_not_found");
    await expect(markThreadRead({ threadId: albertThread })).rejects.toThrow("thread_not_found");
    await expect(moveThread({ threadId: albertThread, fromLabelId: inboxId, to: "Trash" })).rejects.toThrow("thread_not_found");
    await expect(addLabelToMessage({ messageId: albertMessage, labelId: inboxId })).rejects.toThrow("message_not_found");
    await expect(removeLabelFromMessage({ messageId: albertMessage, labelId: inboxId })).rejects.toThrow("message_not_found");
    const stored = await db.query.messages.findFirst({ where: eq(messages.id, albertMessage) });
    expect(stored!.isRead).toBe(false);
  });

  it("refuses another user's attachment", async () => {
    const res = await getAttachment(new Request("https://localhost/x"), { params: Promise.resolve({ id: albertAttachment }) });
    expect(res.status).toBe(404);
  });

  it("refuses to send from, reply to or forward what is another user's", async () => {
    await expect(sendMessage({ addressId: albertAddress, to: "x@example.com", subject: "", bodyHtml: "", bodyText: "" }))
      .rejects.toThrow("unknown_address");
    await expect(replyOrForward({
      parentMessageId: albertMessage, mode: "forward", addressId: aleAddress, additionalTo: "ale@example.com", bodyHtml: "", bodyText: "",
    })).rejects.toThrow("parent_not_found");
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("keeps own labels private, with equal names allowed", async () => {
    signInAs("albert");
    const work = await createLabel({ name: "Work" });
    signInAs("ale");
    expect((await getLabels()).map((l) => l.name)).not.toContain("Work");
    await expect(deleteLabel({ labelId: work.id })).rejects.toThrow("label_not_found");
    await expect(createLabel({ name: "Work" })).resolves.toBeTruthy();
  });

  it("keeps domains, addresses and accounts for the admin", async () => {
    await expect(createDomain({ hostname: "x.test", displayName: "X" })).rejects.toThrow("forbidden");
    await expect(getDomains()).rejects.toThrow("forbidden");
    await expect(createAddress({ domainId, localPart: "ceo", displayName: "x" })).rejects.toThrow("forbidden");
    await expect(getPeople()).rejects.toThrow("forbidden");
    await expect(invitePerson({ name: "x", email: "x@example.com" })).rejects.toThrow("forbidden");
    await expect(createSignInLink({ userId: "albert" })).rejects.toThrow("forbidden");
  });

  it("does not send from a retired domain, but still lists its address", async () => {
    signInAs("albert");
    await db.update(domains).set({ isActive: false });
    expect(await getAddresses()).toMatchObject([{ localPart: "albert", canSend: false }]);
    await expect(sendMessage({ addressId: albertAddress, to: "x@example.com", subject: "", bodyHtml: "", bodyText: "" }))
      .rejects.toThrow("domain_cannot_send");
  });

  it("gives each user one default address", async () => {
    signInAs("albert");
    await createAddress({ domainId, userId: "ale", localPart: "alexia", displayName: "Alexia", isDefault: true });
    const rows = await db.query.addresses.findMany({ where: eq(addresses.isDefault, true) });
    expect(rows.map((r) => r.localPart).sort()).toEqual(["albert", "alexia"]);
  });
});
