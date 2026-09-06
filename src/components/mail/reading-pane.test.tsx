import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReadingPane } from "./reading-pane";

describe("ReadingPane", () => {
  it("renders the iframe fully sandboxed", () => {
    render(<ReadingPane html="<p>Hi</p>" hasBlockedImages={false} />);
    const frame = screen.getByTestId("message-frame");
    expect(frame).toHaveAttribute("sandbox", "");
  });

  it("shows a load-images gate when images are blocked, and reveals them on click", () => {
    render(<ReadingPane html='<img data-blocked-src="https://example.com/a.png">' hasBlockedImages />);
    expect(screen.getByRole("button", { name: /load images/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /load images/i }));
    expect(screen.queryByRole("button", { name: /load images/i })).not.toBeInTheDocument();

    const frame = screen.getByTestId("message-frame") as HTMLIFrameElement;
    expect(frame.srcdoc).toContain('src="https://example.com/a.png"');
  });
});
