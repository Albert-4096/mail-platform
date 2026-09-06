import { describe, it, expect } from "vitest";
import { generateMessageId } from "./message-id";

describe("generateMessageId", () => {
  it("produces an angle-bracketed id at the given domain", () => {
    const id = generateMessageId("m.a1024.dev");
    expect(id).toMatch(/^<[0-9a-f-]+@m\.a1024\.dev>$/);
  });

  it("produces unique ids across calls", () => {
    expect(generateMessageId("m.a1024.dev")).not.toBe(generateMessageId("m.a1024.dev"));
  });
});
