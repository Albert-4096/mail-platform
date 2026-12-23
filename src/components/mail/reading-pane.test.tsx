import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReadingPane } from "./reading-pane";

describe("ReadingPane", () => {
  it("renders the iframe sandboxed: links may open a tab, scripts never run", () => {
    render(
      <ReadingPane
        messages={[
          { id: "m1", html: "<p>Hi</p>", attachments: [], fromAddress: "a@example.com", toAddresses: ["b@example.com"], createdAt: "2026-01-01T00:00:00.000Z" },
        ]}
      />,
    );
    const frame = screen.getByTestId("message-frame");
    expect(frame).toHaveAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
  });

  it("shows a load-images gate when images are blocked, and reveals them on click", () => {
    render(
      <ReadingPane
        messages={[
          {
            id: "m1",
            html: '<img data-blocked-src="https://example.com/a.png">',
            attachments: [],
            fromAddress: "a@example.com",
            toAddresses: ["b@example.com"],
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: /load images/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /load images/i }));
    expect(screen.queryByRole("button", { name: /load images/i })).not.toBeInTheDocument();

    const frame = screen.getByTestId("message-frame") as HTMLIFrameElement;
    expect(frame.srcdoc).toContain('src="https://example.com/a.png"');
  });

  it("renders every message in the thread, not just the last one", () => {
    render(
      <ReadingPane
        messages={[
          { id: "m1", html: "<p>First</p>", attachments: [], fromAddress: "a@example.com", toAddresses: ["b@example.com"], createdAt: "2026-01-01T00:00:00.000Z" },
          { id: "m2", html: "<p>Second</p>", attachments: [], fromAddress: "b@example.com", toAddresses: ["a@example.com"], createdAt: "2026-01-01T00:01:00.000Z" },
        ]}
      />,
    );
    expect(screen.getAllByTestId("message-frame")).toHaveLength(2);
  });

  it("renders a download link for each attachment, pointing at the attachment route", () => {
    render(
      <ReadingPane
        messages={[
          {
            id: "m1",
            html: "<p>Hi</p>",
            attachments: [{ id: "att-1", filename: "invoice.pdf" }],
            fromAddress: "a@example.com",
            toAddresses: ["b@example.com"],
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ]}
      />,
    );
    const link = screen.getByRole("link", { name: "invoice.pdf" });
    expect(link).toHaveAttribute("href", "/api/attachments/att-1");
  });

  it("renders From and To headers for each message", () => {
    render(
      <ReadingPane
        messages={[
          {
            id: "m1",
            html: "<p>Hi</p>",
            attachments: [],
            fromAddress: "sender@example.com",
            toAddresses: ["recipient1@example.com", "recipient2@example.com"],
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ]}
      />,
    );
    expect(screen.getByText("sender@example.com")).toBeInTheDocument();
    expect(screen.getByText("recipient1@example.com, recipient2@example.com")).toBeInTheDocument();
  });
});

describe("ReadingPane folding", () => {
  it("folds older messages to one line and opens them on click", () => {
    render(
      <ReadingPane
        messages={[
          { id: "m1", html: "<p>First</p>", snippet: "First words", attachments: [], fromAddress: "a@example.com", toAddresses: ["b@example.com"], createdAt: "2026-01-01T00:00:00.000Z" },
          { id: "m2", html: "<p>Second</p>", snippet: "Second words", attachments: [], fromAddress: "b@example.com", toAddresses: ["a@example.com"], createdAt: "2026-01-01T00:01:00.000Z" },
        ]}
      />,
    );
    expect(screen.getAllByTestId("message-frame")).toHaveLength(1);
    fireEvent.click(screen.getByText("First words"));
    expect(screen.getAllByTestId("message-frame")).toHaveLength(2);
  });
});
