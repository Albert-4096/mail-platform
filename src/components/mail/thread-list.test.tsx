import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ThreadList } from "./thread-list";

const threads = [
  { id: "1", subject: "Unread thread", snippet: "Hello there", isUnread: true, lastMessageAt: new Date().toISOString() },
  { id: "2", subject: "Read thread", snippet: "Already seen", isUnread: false, lastMessageAt: new Date().toISOString() },
];

describe("ThreadList", () => {
  it("marks unread threads distinctly and calls onSelectThread", () => {
    const onSelectThread = vi.fn();
    render(<ThreadList threads={threads} activeThreadId={null} onSelectThread={onSelectThread} />);

    const unreadItem = screen.getByText("Unread thread");
    expect(unreadItem.closest("li")).toHaveClass("font-semibold");

    const readItem = screen.getByText("Read thread");
    expect(readItem.closest("li")).not.toHaveClass("font-semibold");

    fireEvent.click(unreadItem);
    expect(onSelectThread).toHaveBeenCalledWith("1");
  });
});
