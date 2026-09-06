import { describe, it, expect } from "vitest";
import { parseAddressList, isValidEmail, formatAddress } from "./addresses";

describe("parseAddressList", () => {
  it("parses a bare address", () => {
    expect(parseAddressList("a@example.com")).toEqual([{ email: "a@example.com" }]);
  });

  it("parses a display name with angle brackets", () => {
    expect(parseAddressList('"Jane Doe" <jane@example.com>')).toEqual([
      { name: "Jane Doe", email: "jane@example.com" },
    ]);
  });

  it("parses multiple comma-separated addresses, ignoring commas inside quoted names", () => {
    expect(parseAddressList('"Doe, Jane" <jane@example.com>, bob@example.com')).toEqual([
      { name: "Doe, Jane", email: "jane@example.com" },
      { email: "bob@example.com" },
    ]);
  });

  it("drops entries with an invalid email", () => {
    expect(parseAddressList("not-an-email, ok@example.com")).toEqual([{ email: "ok@example.com" }]);
  });

  it("returns an empty array for empty input", () => {
    expect(parseAddressList("")).toEqual([]);
  });
});

describe("isValidEmail", () => {
  it("accepts a normal address", () => {
    expect(isValidEmail("a@example.com")).toBe(true);
  });

  it("rejects addresses with no domain", () => {
    expect(isValidEmail("a@")).toBe(false);
  });
});

describe("formatAddress", () => {
  it("includes the name when present", () => {
    expect(formatAddress({ name: "Jane Doe", email: "jane@example.com" })).toBe("Jane Doe <jane@example.com>");
  });

  it("is just the email when there is no name", () => {
    expect(formatAddress({ email: "jane@example.com" })).toBe("jane@example.com");
  });
});
