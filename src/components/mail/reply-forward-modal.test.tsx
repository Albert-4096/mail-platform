import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ReplyForwardModal } from "./reply-forward-modal";

const addresses = [
  { id: "addr-1", label: "sales@m.a1024.dev" },
  { id: "addr-2", label: "hello@m.a1024.dev", isDefault: true },
];

const parentMessage = {
  fromAddress: "friend@example.com",
  createdAt: "2026-01-01T00:00:00.000Z",
  bodyHtml: "<p>Original body</p>",
};

describe("ReplyForwardModal", () => {
  it("forward mode has no recipient by default and disables Send until one is entered", () => {
    render(
      <ReplyForwardModal mode="forward" parentMessage={parentMessage} addresses={addresses} onSend={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: /send/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "friend@example.com" } });
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });

  it("reply mode has no To field and Send is enabled immediately", () => {
    render(
      <ReplyForwardModal mode="reply" parentMessage={parentMessage} addresses={addresses} onSend={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.queryByLabelText("To")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });

  it("calls onClose when Cancel is clicked", () => {
    const onClose = vi.fn();
    render(
      <ReplyForwardModal mode="reply-all" parentMessage={parentMessage} addresses={addresses} onSend={vi.fn()} onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it("defaults the From address to the one flagged isDefault and includes the chosen addressId when sending", () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    render(
      <ReplyForwardModal mode="reply" parentMessage={parentMessage} addresses={addresses} onSend={onSend} onClose={vi.fn()} />,
    );
    expect((screen.getByLabelText("From") as HTMLSelectElement).value).toBe("addr-2");

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "addr-1" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));

    expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ addressId: "addr-1" }));
  });

  it("initializes the editor with the original message quoted", () => {
    render(
      <ReplyForwardModal mode="reply" parentMessage={parentMessage} addresses={addresses} onSend={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByText(/friend@example.com wrote:/)).toBeInTheDocument();
    expect(screen.getByText("Original body")).toBeInTheDocument();
  });

  it("escapes the parent's fromAddress before embedding it in the quote", () => {
    render(
      <ReplyForwardModal
        mode="reply"
        parentMessage={{ ...parentMessage, fromAddress: '<img src=x onerror=alert(1)> <a@example.com>' }}
        addresses={addresses}
        onSend={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(document.querySelector("img[onerror]")).not.toBeInTheDocument();
  });

  it("shows a visible error and re-enables Send when the send fails", async () => {
    const onSend = vi.fn().mockRejectedValue(new Error("network_down"));
    render(
      <ReplyForwardModal mode="reply" parentMessage={parentMessage} addresses={addresses} onSend={onSend} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /send/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("network_down"));
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });

  it("disables Send while a send is in flight, preventing a double-submit", async () => {
    let resolveSend!: () => void;
    const onSend = vi.fn(() => new Promise<void>((resolve) => { resolveSend = resolve; }));
    render(
      <ReplyForwardModal mode="reply" parentMessage={parentMessage} addresses={addresses} onSend={onSend} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /send/i })).toBeDisabled());

    resolveSend();
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
  });
});
