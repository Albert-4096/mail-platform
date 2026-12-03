import { describe, it, expect } from "vitest";
import { parseMailbox, initials, avatarHue } from "./display";

describe("parseMailbox", () => {
  it("splits a name and an address", () => {
    expect(parseMailbox("Mara Chen <mara@example.com>")).toEqual({ name: "Mara Chen", email: "mara@example.com" });
  });

  it("handles a quoted name", () => {
    expect(parseMailbox('"Chen, Mara" <mara@example.com>')).toEqual({ name: "Chen, Mara", email: "mara@example.com" });
  });

  it("uses the address as the name when there is no name", () => {
    expect(parseMailbox("mara@example.com")).toEqual({ name: "mara@example.com", email: "mara@example.com" });
    expect(parseMailbox("<mara@example.com>")).toEqual({ name: "mara@example.com", email: "mara@example.com" });
  });
});

describe("initials", () => {
  it("takes the first and last word", () => {
    expect(initials("Mara Lee Chen")).toBe("MC");
  });

  it("uses the local part of a bare address", () => {
    expect(initials("jon.bell@example.com")).toBe("JB");
    expect(initials("noreply@example.com")).toBe("NO");
  });
});

describe("avatarHue", () => {
  it("is stable and case-insensitive", () => {
    expect(avatarHue("A@example.com")).toBe(avatarHue("a@example.com"));
    expect(avatarHue("a@example.com")).toBeGreaterThanOrEqual(0);
    expect(avatarHue("a@example.com")).toBeLessThan(360);
  });
});
