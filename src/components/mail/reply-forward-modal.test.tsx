import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReplyForwardModal } from "./reply-forward-modal";

describe("ReplyForwardModal", () => {
  it("forward mode has no recipient by default and disables Send until one is entered", () => {
    render(<ReplyForwardModal mode="forward" onSend={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: /send/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "friend@example.com" } });
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });

  it("reply mode has no To field and Send is enabled immediately", () => {
    render(<ReplyForwardModal mode="reply" onSend={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByLabelText("To")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send/i })).not.toBeDisabled();
  });

  it("calls onClose when Cancel is clicked", () => {
    const onClose = vi.fn();
    render(<ReplyForwardModal mode="reply-all" onSend={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onClose).toHaveBeenCalled();
  });
});
