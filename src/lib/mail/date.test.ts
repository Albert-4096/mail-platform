import { describe, it, expect, vi, afterEach } from "vitest";
import { formatThreadDate } from "./date";

describe("formatThreadDate", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a time for a message sent earlier today", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-05T12:00:00.000Z"));
    // Same instant as "now": guaranteed to land on the same local calendar
    // day no matter what timezone the test runs in.
    expect(formatThreadDate("2026-03-05T12:00:00.000Z")).toBe(
      new Date("2026-03-05T12:00:00.000Z").toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
    );
  });

  it("labels yesterday's messages as Yesterday", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-05T12:00:00.000Z"));
    // Exactly 24h before "now": always exactly one local calendar day
    // earlier, regardless of the runner's timezone offset.
    expect(formatThreadDate("2026-03-04T12:00:00.000Z")).toBe("Yesterday");
  });

  it("omits the year for older messages sent this year", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-05T12:00:00.000Z"));
    expect(formatThreadDate("2026-01-10T12:00:00.000Z")).toBe("Jan 10");
  });

  it("includes the year for messages from a previous year", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-05T12:00:00.000Z"));
    expect(formatThreadDate("2024-12-25T12:00:00.000Z")).toBe("Dec 25, 2024");
  });
});
