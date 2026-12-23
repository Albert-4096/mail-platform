import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// The SSE hook opens a real EventSource, which jsdom doesn't implement — not
// relevant to this test, so stub it out entirely.
vi.mock("@/hooks/use-mail-events", () => ({ useMailEvents: vi.fn() }));

const getAddressesMock = vi.hoisted(() => vi.fn());
const getLabelsMock = vi.hoisted(() => vi.fn());
const getThreadsForLabelMock = vi.hoisted(() => vi.fn());
const getThreadWithMessagesMock = vi.hoisted(() => vi.fn());
vi.mock("@/actions/mail-queries", () => ({
  getAddresses: getAddressesMock,
  getLabels: getLabelsMock,
  getThreadsForLabel: getThreadsForLabelMock,
  getThreadWithMessages: getThreadWithMessagesMock,
}));

const sendMessageMock = vi.hoisted(() => vi.fn());
vi.mock("@/actions/send-message", () => ({ sendMessage: sendMessageMock }));

const createLabelMock = vi.hoisted(() => vi.fn());
vi.mock("@/actions/labels", () => ({ createLabel: createLabelMock }));

const replyOrForwardMock = vi.hoisted(() => vi.fn());
vi.mock("@/actions/reply-or-forward", () => ({ replyOrForward: replyOrForwardMock }));

const markThreadReadMock = vi.hoisted(() => vi.fn());
const moveThreadMock = vi.hoisted(() => vi.fn());
vi.mock("@/actions/thread-actions", () => ({ markThreadRead: markThreadReadMock, moveThread: moveThreadMock }));

vi.mock("@/actions/people", () => ({ getMe: vi.fn().mockResolvedValue({ id: "admin", isAdmin: true }) }));

import MailPage from "./page";

describe("MailPage", () => {
  beforeEach(() => {
    getAddressesMock.mockReset().mockResolvedValue([
      { id: "addr-1", localPart: "hello", hostname: "m.a1024.dev", displayName: "Hello", isDefault: true },
    ]);
    getLabelsMock.mockReset().mockResolvedValue([{ id: "label-1", name: "Inbox", isSystem: true }]);
    getThreadsForLabelMock.mockReset().mockResolvedValue([]);
    getThreadWithMessagesMock.mockReset();
    sendMessageMock.mockReset().mockResolvedValue({ threadId: "t1", messageId: "m1" });
    createLabelMock.mockReset();
    replyOrForwardMock.mockReset().mockResolvedValue({ threadId: "t1", messageId: "m2" });
    markThreadReadMock.mockReset().mockResolvedValue(undefined);
    moveThreadMock.mockReset().mockResolvedValue(undefined);
  });

  const oneMessageThread = {
    id: "thread-1",
    subject: "Hi there",
    messages: [
      {
        id: "msg-1",
        direction: "inbound",
        fromAddress: "Friend <friend@example.com>",
        toAddresses: ["hello@m.a1024.dev"],
        ccAddresses: [],
        subject: "Hi there",
        bodyHtml: "<p>hi</p>",
        bodyText: "hi",
        isRead: false,
        createdAt: "2026-01-01T00:00:00.000Z",
        attachments: [],
      },
    ],
  };

  it("marks an unread thread read when it is opened", async () => {
    getThreadsForLabelMock.mockResolvedValue([
      { id: "thread-1", subject: "Hi there", snippet: "hello", isUnread: true, lastMessageAt: "2026-01-01T00:00:00.000Z", correspondent: "Friend <friend@example.com>", messageCount: 1 },
    ]);
    getThreadWithMessagesMock.mockResolvedValue(oneMessageThread);

    render(<MailPage />);
    fireEvent.click(await screen.findByText("Hi there"));

    await waitFor(() => expect(markThreadReadMock).toHaveBeenCalledWith({ threadId: "thread-1" }));
  });

  it("archives the open thread from the reader toolbar and removes it from the list", async () => {
    getThreadsForLabelMock.mockResolvedValue([
      { id: "thread-1", subject: "Hi there", snippet: "hello", isUnread: false, lastMessageAt: "2026-01-01T00:00:00.000Z", correspondent: "Friend <friend@example.com>", messageCount: 1 },
    ]);
    getThreadWithMessagesMock.mockResolvedValue(oneMessageThread);

    render(<MailPage />);
    fireEvent.click(await screen.findByText("Hi there"));
    await screen.findByRole("button", { name: "Reply to Friend" });

    const archiveButtons = screen.getAllByRole("button", { name: "Archive" });
    fireEvent.click(archiveButtons.at(-1)!);

    await waitFor(() => expect(moveThreadMock).toHaveBeenCalledWith({ threadId: "thread-1", fromLabelId: "label-1", to: "Archive" }));
    expect(screen.queryByText("Hi there")).not.toBeInTheDocument();
    expect(markThreadReadMock).not.toHaveBeenCalled();
  });

  it("base64-encodes a selected attachment and includes it in the sendMessage call, not an empty array", async () => {
    render(<MailPage />);

    // Wait for the initial data (addresses + labels) to land before opening
    // Compose — ComposeModal picks its default address from the addresses
    // prop at mount time, so it must already be populated by then.
    await waitFor(() => expect(getAddressesMock).toHaveBeenCalled());
    await screen.findByRole("button", { name: "Inbox" });

    fireEvent.click(screen.getByRole("button", { name: /compose/i }));

    fireEvent.change(screen.getByLabelText("To"), { target: { value: "friend@example.com" } });

    const file = new File(["hello"], "greeting.txt", { type: "text/plain" });
    fireEvent.change(screen.getByLabelText(/attach/i), { target: { files: [file] } });

    fireEvent.click(screen.getByRole("button", { name: /send/i }));

    await waitFor(() => expect(sendMessageMock).toHaveBeenCalled());
    const call = sendMessageMock.mock.calls[0]![0];
    expect(call.addressId).toBe("addr-1");
    expect(call.attachments).toHaveLength(1);
    expect(call.attachments[0]).toMatchObject({ filename: "greeting.txt", contentType: "text/plain" });
    expect(Buffer.from(call.attachments[0].content, "base64").toString("utf-8")).toBe("hello");
  });

  it("reply is disabled with no thread selected, then wires replyOrForward with the resolved addressId and refreshes the thread", async () => {
    getThreadsForLabelMock.mockResolvedValue([
      { id: "thread-1", subject: "Hi there", snippet: "hello", isUnread: false, lastMessageAt: "2026-01-01T00:00:00.000Z" },
    ]);
    getThreadWithMessagesMock.mockResolvedValue({
      id: "thread-1",
      subject: "Hi there",
      messages: [
        {
          id: "msg-1",
          direction: "inbound",
          fromAddress: "friend@example.com",
          toAddresses: ["hello@m.a1024.dev"],
          ccAddresses: [],
          subject: "Hi there",
          bodyHtml: "<p>hi</p>",
          bodyText: "hi",
          isRead: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          attachments: [],
        },
      ],
    });

    render(<MailPage />);
    await screen.findByRole("button", { name: "Inbox" });

    expect(screen.getByRole("button", { name: "Reply" })).toBeDisabled();

    fireEvent.click(await screen.findByText("Hi there"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reply" })).not.toBeDisabled());

    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(screen.queryByLabelText("To")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /send/i }));

    await waitFor(() => expect(replyOrForwardMock).toHaveBeenCalled());
    const call = replyOrForwardMock.mock.calls[0]![0];
    expect(call).toMatchObject({
      parentMessageId: "msg-1",
      mode: "reply",
      addressId: "addr-1",
    });

    // Modal closes and the active thread's messages are re-fetched after a successful send.
    await waitFor(() => expect(getThreadWithMessagesMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog", { name: "Reply" })).not.toBeInTheDocument();
  });

  it("forward mode passes the entered recipient through as additionalTo", async () => {
    getThreadsForLabelMock.mockResolvedValue([
      { id: "thread-1", subject: "Hi there", snippet: "hello", isUnread: false, lastMessageAt: "2026-01-01T00:00:00.000Z" },
    ]);
    getThreadWithMessagesMock.mockResolvedValue({
      id: "thread-1",
      subject: "Hi there",
      messages: [
        {
          id: "msg-1",
          direction: "inbound",
          fromAddress: "friend@example.com",
          toAddresses: ["hello@m.a1024.dev"],
          ccAddresses: [],
          subject: "Hi there",
          bodyHtml: "<p>hi</p>",
          bodyText: "hi",
          isRead: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          attachments: [],
        },
      ],
    });

    render(<MailPage />);
    await screen.findByRole("button", { name: "Inbox" });
    fireEvent.click(await screen.findByText("Hi there"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Forward" })).not.toBeDisabled());

    fireEvent.click(screen.getByRole("button", { name: "Forward" }));
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "someone@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));

    await waitFor(() => expect(replyOrForwardMock).toHaveBeenCalled());
    expect(replyOrForwardMock.mock.calls[0]![0]).toMatchObject({
      mode: "forward",
      additionalTo: "someone@example.com",
    });
  });

  it("opens the shortcut list with ?, closes the open thread with Esc, and replies with r", async () => {
    getThreadsForLabelMock.mockResolvedValue([
      { id: "thread-1", subject: "Hi there", snippet: "hello", isUnread: false, lastMessageAt: "2026-01-01T00:00:00.000Z", correspondent: "Friend <friend@example.com>", messageCount: 1 },
    ]);
    getThreadWithMessagesMock.mockResolvedValue(oneMessageThread);
    render(<MailPage />);
    await screen.findByText("Hi there");

    fireEvent.keyDown(window, { key: "?" });
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "j" });
    fireEvent.keyDown(window, { key: "o" });
    await screen.findByRole("button", { name: "Reply to Friend" });

    fireEvent.keyDown(window, { key: "r" });
    expect(screen.getByRole("dialog", { name: "Reply" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Reply" }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Reply" })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Reply to Friend" })).not.toBeInTheDocument();
  });
});
