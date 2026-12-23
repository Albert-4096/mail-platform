import { describe, it, expect, vi } from "vitest";
import { mailEvents, publishEvent } from "./events";

describe("mailEvents", () => {
  it("delivers a published event to listeners", () => {
    const listener = vi.fn();
    mailEvents.on("event", listener);
    publishEvent({ type: "new-message", userId: "admin", threadId: "t1", messageId: "m1" });
    expect(listener).toHaveBeenCalledWith({ type: "new-message", userId: "admin", threadId: "t1", messageId: "m1" });
    mailEvents.off("event", listener);
  });
});
