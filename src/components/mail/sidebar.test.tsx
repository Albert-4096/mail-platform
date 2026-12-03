import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Sidebar } from "./sidebar";

const labels = [
  { id: "1", name: "Inbox", isSystem: true },
  { id: "2", name: "Work", isSystem: false },
];

const addresses = [
  { id: "a1", label: "albert@alberyt.xyz" },
  { id: "a2", label: "admin@alberyt.xyz" },
];

const defaultProps = {
  labels,
  activeLabelId: "1",
  onSelectLabel: vi.fn(),
  onCompose: vi.fn(),
  onCreateLabel: vi.fn(),
  addresses,
  addressFilter: "all",
  onSelectAddressFilter: vi.fn(),
};

describe("Sidebar", () => {
  it("renders every label and calls onSelectLabel when clicked", () => {
    const onSelectLabel = vi.fn();
    render(<Sidebar {...defaultProps} onSelectLabel={onSelectLabel} />);
    expect(screen.getByText("Inbox")).toBeInTheDocument();
    expect(screen.getByText("Work")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Work"));
    expect(onSelectLabel).toHaveBeenCalledWith("2");
  });

  it("calls onCompose when the compose button is clicked", () => {
    const onCompose = vi.fn();
    render(<Sidebar {...defaultProps} onCompose={onCompose} />);
    fireEvent.click(screen.getByRole("button", { name: /compose/i }));
    expect(onCompose).toHaveBeenCalled();
  });

  it("calls onCreateLabel with the trimmed name and closes the form on submit", () => {
    const onCreateLabel = vi.fn();
    render(<Sidebar {...defaultProps} onCreateLabel={onCreateLabel} />);
    fireEvent.click(screen.getByRole("button", { name: "New label" }));

    const input = screen.getByLabelText("New label name");
    fireEvent.change(input, { target: { value: "  Travel  " } });
    fireEvent.submit(screen.getByLabelText("Create label"));

    expect(onCreateLabel).toHaveBeenCalledWith("Travel");
    expect(screen.queryByLabelText("New label name")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New label" })).toBeInTheDocument();
  });

  it("lists every address plus All addresses and Unassigned, and reports the selection", () => {
    const onSelectAddressFilter = vi.fn();
    render(<Sidebar {...defaultProps} onSelectAddressFilter={onSelectAddressFilter} />);

    expect(screen.getByRole("button", { name: "All addresses" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "admin@alberyt.xyz" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unassigned" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "albert@alberyt.xyz" }));
    expect(onSelectAddressFilter).toHaveBeenCalledWith("a1");
  });
});
