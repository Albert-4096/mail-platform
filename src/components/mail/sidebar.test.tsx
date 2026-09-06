import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Sidebar } from "./sidebar";

const labels = [
  { id: "1", name: "Inbox", isSystem: true },
  { id: "2", name: "Work", isSystem: false },
];

describe("Sidebar", () => {
  it("renders every label and calls onSelectLabel when clicked", () => {
    const onSelectLabel = vi.fn();
    render(<Sidebar labels={labels} activeLabelId="1" onSelectLabel={onSelectLabel} onCompose={vi.fn()} />);
    expect(screen.getByText("Inbox")).toBeInTheDocument();
    expect(screen.getByText("Work")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Work"));
    expect(onSelectLabel).toHaveBeenCalledWith("2");
  });

  it("calls onCompose when the compose button is clicked", () => {
    const onCompose = vi.fn();
    render(<Sidebar labels={labels} activeLabelId="1" onSelectLabel={vi.fn()} onCompose={onCompose} />);
    fireEvent.click(screen.getByRole("button", { name: /compose/i }));
    expect(onCompose).toHaveBeenCalled();
  });
});
