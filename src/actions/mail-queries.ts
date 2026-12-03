"use server";
import { z } from "zod";
import { eq, inArray, asc, desc } from "drizzle-orm";
import { requireVerifiedSession } from "@/lib/require-session";
import { db } from "@/db/client";
import { labels, messages, messageLabels, threads, addresses } from "@/db/schema";

export interface AddressOption {
  id: string;
  localPart: string;
  hostname: string;
  displayName: string;
  isDefault: boolean;
}

export async function getAddresses(): Promise<AddressOption[]> {
  await requireVerifiedSession();

  const rows = await db.query.addresses.findMany({ with: { domain: true } });

  return rows.map((a) => {
    if (!a.domain) throw new Error("address_missing_domain");
    return {
      id: a.id,
      localPart: a.localPart,
      hostname: a.domain.hostname,
      displayName: a.displayName,
      isDefault: a.isDefault,
    };
  });
}

export interface LabelSummary {
  id: string;
  name: string;
  isSystem: boolean;
}

export async function getLabels(): Promise<LabelSummary[]> {
  await requireVerifiedSession();

  const rows = await db.query.labels.findMany({ orderBy: [asc(labels.createdAt)] });
  return rows.map((l) => ({ id: l.id, name: l.name, isSystem: l.isSystem }));
}

export interface ThreadSummary {
  id: string;
  subject: string;
  snippet: string;
  isUnread: boolean;
  lastMessageAt: string;
  // Who the thread is with: the sender of the newest message, or its first
  // recipient when that message is one you sent.
  correspondent: string;
  // Your own address on the newest message: where it arrived, or what it was sent from.
  ownAddress: string;
  messageCount: number;
}

// "address" narrows to threads with a message naming that address in from/to/cc
// (switching to one address, like switching Gmail accounts). "unassigned" narrows
// to inbound messages addressed to a local-part at one of your domains that has
// no registered address — i.e. mail caught by Resend's domain-wide catch-all that
// you haven't explicitly set up yet.
const AddressFilter = z.union([
  z.object({ type: z.literal("address"), addressId: z.string().uuid() }),
  z.object({ type: z.literal("unassigned") }),
]);

const GetThreadsForLabelInput = z.object({
  labelId: z.string().uuid(),
  addressFilter: AddressFilter.optional(),
}).strict();

export async function getThreadsForLabel(input: unknown): Promise<ThreadSummary[]> {
  await requireVerifiedSession();
  const { labelId: parsedLabelId, addressFilter } = GetThreadsForLabelInput.parse(input);

  const labeledMessages = await db.query.messageLabels.findMany({
    where: eq(messageLabels.labelId, parsedLabelId),
    with: { message: { columns: { threadId: true } } },
  });
  const threadIds = [...new Set(labeledMessages.map((m) => m.message.threadId))];
  if (threadIds.length === 0) return [];

  const rows = await db.query.threads.findMany({
    where: inArray(threads.id, threadIds),
    orderBy: [desc(threads.lastMessageAt)],
    with: { messages: { orderBy: [desc(messages.createdAt)] } },
  });

  const filtered = addressFilter ? await applyAddressFilter(rows, addressFilter) : rows;

  return filtered.map((t) => ({
    id: t.id,
    subject: t.subject,
    snippet: t.messages[0]?.snippet ?? "",
    isUnread: t.messages.some((m) => !m.isRead),
    lastMessageAt: t.lastMessageAt.toISOString(),
    correspondent: correspondentOf(t.messages[0]),
    ownAddress: ownAddressOf(t.messages[0]),
    messageCount: t.messages.length,
  }));
}

function ownAddressOf(message?: { direction: string; fromAddress: string; toAddresses: string[] }): string {
  if (!message) return "";
  return message.direction === "outbound" ? message.fromAddress : (message.toAddresses[0] ?? "");
}

function correspondentOf(message?: { direction: string; fromAddress: string; toAddresses: string[] }): string {
  if (!message) return "";
  return message.direction === "outbound" ? (message.toAddresses[0] ?? message.fromAddress) : message.fromAddress;
}

async function applyAddressFilter<T extends { messages: { direction: string; fromAddress: string; toAddresses: string[]; ccAddresses: string[] }[] }>(
  rows: T[],
  filter: z.infer<typeof AddressFilter>,
): Promise<T[]> {
  if (filter.type === "address") {
    const target = await db.query.addresses.findFirst({
      where: eq(addresses.id, filter.addressId),
      with: { domain: true },
    });
    if (!target?.domain) throw new Error("address_not_found");
    const email = `${target.localPart}@${target.domain.hostname}`.toLowerCase();

    return rows.filter((t) => t.messages.some((m) =>
      m.fromAddress.toLowerCase() === email
      || m.toAddresses.some((a) => a.toLowerCase() === email)
      || m.ccAddresses.some((a) => a.toLowerCase() === email),
    ));
  }

  const [domainRows, addressRows] = await Promise.all([
    db.query.domains.findMany(),
    db.query.addresses.findMany({ with: { domain: true } }),
  ]);
  const ownedHostnames = new Set(domainRows.map((d) => d.hostname.toLowerCase()));
  const ownedAddresses = new Set(
    addressRows.filter((a) => a.domain).map((a) => `${a.localPart}@${a.domain!.hostname}`.toLowerCase()),
  );
  const isUnassigned = (email: string) => {
    const lower = email.toLowerCase();
    const hostname = lower.split("@")[1];
    return hostname !== undefined && ownedHostnames.has(hostname) && !ownedAddresses.has(lower);
  };

  return rows.filter((t) => t.messages.some((m) =>
    m.direction === "inbound" && [...m.toAddresses, ...m.ccAddresses].some(isUnassigned),
  ));
}

export interface ThreadMessageAttachment {
  id: string;
  filename: string;
}

export interface ThreadMessageDetail {
  id: string;
  direction: "inbound" | "outbound";
  fromAddress: string;
  toAddresses: string[];
  ccAddresses: string[];
  subject: string;
  bodyHtml: string;
  bodyText: string;
  isRead: boolean;
  createdAt: string;
  attachments: ThreadMessageAttachment[];
}

export interface ThreadWithMessages {
  id: string;
  subject: string;
  messages: ThreadMessageDetail[];
}

const GetThreadWithMessagesInput = z.object({ threadId: z.string().uuid() }).strict();

export async function getThreadWithMessages(input: unknown): Promise<ThreadWithMessages> {
  await requireVerifiedSession();
  const { threadId: parsedThreadId } = GetThreadWithMessagesInput.parse(input);

  const thread = await db.query.threads.findFirst({
    where: eq(threads.id, parsedThreadId),
    with: { messages: { orderBy: [asc(messages.createdAt)], with: { attachments: true } } },
  });
  if (!thread) throw new Error("thread_not_found");

  return {
    id: thread.id,
    subject: thread.subject,
    messages: thread.messages.map((m) => ({
      id: m.id,
      direction: m.direction,
      fromAddress: m.fromAddress,
      toAddresses: m.toAddresses,
      ccAddresses: m.ccAddresses,
      subject: m.subject,
      bodyHtml: m.bodyHtml,
      bodyText: m.bodyText,
      isRead: m.isRead,
      createdAt: m.createdAt.toISOString(),
      attachments: m.attachments.map((a) => ({ id: a.id, filename: a.filename })),
    })),
  };
}
