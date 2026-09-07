import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReadingPane } from "./reading-pane";

describe("ReadingPane", () => {
  it("renders the iframe fully sandboxed", () => {
    render(<ReadingPane messages={[{ id: "m1", html: "<p>Hi</p>", attachments: [] }]} />);
    const frame = screen.getByTestId("message-frame");
    expect(frame).toHaveAttribute("sandbox", "");
  });

  it("shows a load-images gate when images are blocked, and reveals them on click", () => {
    render(
      <ReadingPane
        messages={[{ id: "m1", html: '<img data-blocked-src="https://example.com/a.png">', attachments: [] }]}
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
          { id: "m1", html: "<p>First</p>", attachments: [] },
          { id: "m2", html: "<p>Second</p>", attachments: [] },
        ]}
      />,
    );
    expect(screen.getAllByTestId("message-frame")).toHaveLength(2);
  });

  it("renders a download link for each attachment, pointing at the attachment route", () => {
    render(
      <ReadingPane
        messages={[
          { id: "m1", html: "<p>Hi</p>", attachments: [{ id: "att-1", filename: "invoice.pdf" }] },
        ]}
      />,
    );
    const link = screen.getByRole("link", { name: "invoice.pdf" });
    expect(link).toHaveAttribute("href", "/api/attachments/att-1");
  });
});
