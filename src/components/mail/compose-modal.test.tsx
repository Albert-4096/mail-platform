import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ComposeModal } from "./compose-modal";

function makeFile(name: string, sizeBytes: number): File {
  return new File([new Uint8Array(sizeBytes)], name, { type: "application/octet-stream" });
}

// The isDefault:true address is deliberately NOT first in this array: if the
// default-selection test below passed with isDefault on array position 0, it
// couldn't distinguish "picked because isDefault" from "picked because it's
// first" — putting it second forces the assertion to prove the flag is what
// drives the selection, not array order.
const addresses = [
  { id: "addr-1", label: "sales@m.a1024.dev" },
  { id: "addr-2", label: "hello@m.a1024.dev", isDefault: true },
];

describe("ComposeModal", () => {
  it("disables Send and shows an error when attachments exceed 40MB combined", () => {
    render(<ComposeModal onSend={vi.fn()} onClose={vi.fn()} addresses={addresses} />);
    const input = screen.getByLabelText(/attach/i) as HTMLInputElement;
    // 32MB of raw bytes is under the naive 40MB raw-byte cap, but base64
    // encoding inflates it to ~42.7MB, which the server (send-message.ts)
    // rejects. This size must trip the client-side error too, or the client
    // gives false "you're fine" feedback that the server then contradicts.
    const bigFile = makeFile("big.bin", 32 * 1024 * 1024);
    fireEvent.change(input, { target: { files: [bigFile] } });

    expect(screen.getByRole("alert")).toHaveTextContent(/40MB/i);
    expect(screen.getByRole("button", { name: /send/i })).toBeDisabled();
  });

  it("lists selected attachments by filename and lets the user remove one", () => {
    render(<ComposeModal onSend={vi.fn()} onClose={vi.fn()} addresses={addresses} />);
    const input = screen.getByLabelText(/attach/i) as HTMLInputElement;
    const fileA = makeFile("resume.pdf", 1024);
    const fileB = makeFile("photo.png", 2048);

    fireEvent.change(input, { target: { files: [fileA, fileB] } });

    expect(screen.getByText("resume.pdf")).toBeInTheDocument();
    expect(screen.getByText("photo.png")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /remove resume.pdf/i }));

    expect(screen.queryByText("resume.pdf")).not.toBeInTheDocument();
    expect(screen.getByText("photo.png")).toBeInTheDocument();
  });

  it("enables Send once a recipient is present and attachments are within the cap", () => {
    render(<ComposeModal onSend={vi.fn()} onClose={vi.fn()} addresses={addresses} />);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "friend@example.com" } });
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });

  it("defaults the From address to the one flagged isDefault and includes the chosen addressId when sending", () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    render(<ComposeModal onSend={onSend} onClose={vi.fn()} addresses={addresses} />);

    // addr-2 is isDefault:true but sits second in the array — this proves the
    // selection is driven by the flag, not by picking the first option.
    expect((screen.getByLabelText("From") as HTMLSelectElement).value).toBe("addr-2");

    fireEvent.change(screen.getByLabelText("To"), { target: { value: "friend@example.com" } });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "addr-1" } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));

    expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ addressId: "addr-1" }));
  });

  it("calls onClose when Cancel is clicked, without sending", () => {
    const onSend = vi.fn();
    const onClose = vi.fn();
    render(<ComposeModal onSend={onSend} onClose={onClose} addresses={addresses} />);
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onClose).toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("shows a visible error and re-enables Send when the send fails, without an unhandled rejection", async () => {
    const onSend = vi.fn().mockRejectedValue(new Error("network_down"));
    render(<ComposeModal onSend={onSend} onClose={vi.fn()} addresses={addresses} />);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "friend@example.com" } });

    fireEvent.click(screen.getByRole("button", { name: /send/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("network_down"));
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });

  it("disables Send while a send is in flight, preventing a double-submit", async () => {
    let resolveSend!: () => void;
    const onSend = vi.fn(() => new Promise<void>((resolve) => { resolveSend = resolve; }));
    render(<ComposeModal onSend={onSend} onClose={vi.fn()} addresses={addresses} />);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "friend@example.com" } });

    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /send/i })).toBeDisabled());

    resolveSend();
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
  });
});

describe("ComposeModal keys", () => {
  it("sends on Ctrl+Enter", async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    render(<ComposeModal onSend={onSend} onClose={vi.fn()} addresses={addresses} />);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "a@example.com" } });
    fireEvent.keyDown(screen.getByLabelText("To"), { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(onSend).toHaveBeenCalled());
  });

  it("moves from To to Subject on Enter", () => {
    render(<ComposeModal onSend={vi.fn()} onClose={vi.fn()} addresses={addresses} />);
    fireEvent.keyDown(screen.getByLabelText("To"), { key: "Enter" });
    expect(screen.getByLabelText("Subject")).toHaveFocus();
  });

  it("closes on Esc when empty, and needs a second Esc once text is typed", () => {
    const onClose = vi.fn();
    const { unmount } = render(<ComposeModal onSend={vi.fn()} onClose={onClose} addresses={addresses} />);
    fireEvent.keyDown(screen.getByLabelText("To"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    const onClose2 = vi.fn();
    render(<ComposeModal onSend={vi.fn()} onClose={onClose2} addresses={addresses} />);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "a@example.com" } });
    fireEvent.keyDown(screen.getByLabelText("To"), { key: "Escape" });
    expect(onClose2).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(/esc again/i);
    fireEvent.keyDown(screen.getByLabelText("To"), { key: "Escape" });
    expect(onClose2).toHaveBeenCalledTimes(1);
  });
});
