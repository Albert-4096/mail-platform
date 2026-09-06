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
  });

  it("base64-encodes a selected attachment and includes it in the sendMessage call, not an empty array", async () => {
    render(<MailPage />);

    // Wait for the initial data (addresses + labels) to land before opening
    // Compose — ComposeModal picks its default address from the addresses
    // prop at mount time, so it must already be populated by then.
    await waitFor(() => expect(getAddressesMock).toHaveBeenCalled());
    await screen.findByText("Inbox");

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
});
