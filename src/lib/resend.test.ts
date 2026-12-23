import { describe, it, expect, vi, beforeEach } from "vitest";

const sendMock = vi.fn();
const keys: string[] = [];
vi.mock("resend", () => {
  class Resend {
    constructor(key: string) {
      keys.push(key);
    }
    emails = { send: sendMock };
  }
  return { Resend };
});

import { sendEmailWithRetry, resetResendClient } from "./resend";

const baseParams = {
  from: "a@example.com",
  to: ["b@example.com"],
  subject: "Hi",
  html: "<p>Hi</p>",
  text: "Hi",
};

describe("sendEmailWithRetry", () => {
  beforeEach(() => {
    resetResendClient();
    sendMock.mockReset();
    process.env.RESEND_API_KEY = "test-key";
  });

  it("returns the id on success", async () => {
    sendMock.mockResolvedValue({ data: { id: "abc123" }, error: null });
    const result = await sendEmailWithRetry(baseParams);
    expect(result).toEqual({ id: "abc123" });
  });

  it("uses the second account's key only for its own domain", async () => {
    process.env.RESEND_EXTRA_DOMAIN = "second.example";
    process.env.RESEND_EXTRA_API_KEY = "extra-key";
    sendMock.mockResolvedValue({ data: { id: "abc123" }, error: null });
    keys.length = 0;
    await sendEmailWithRetry({ ...baseParams, from: "Team <contact@second.example>" });
    await sendEmailWithRetry(baseParams);
    expect(keys).toEqual(["extra-key", "test-key"]);
  });

  it("retries on rate_limit_exceeded and eventually succeeds", async () => {
    sendMock
      .mockResolvedValueOnce({ data: null, error: { name: "rate_limit_exceeded", message: "slow down" } })
      .mockResolvedValueOnce({ data: { id: "abc123" }, error: null });
    const result = await sendEmailWithRetry(baseParams);
    expect(result).toEqual({ id: "abc123" });
    expect(sendMock).toHaveBeenCalledTimes(2);
  });

  it("throws after exhausting retries", async () => {
    sendMock.mockResolvedValue({ data: null, error: { name: "rate_limit_exceeded", message: "slow down" } });
    await expect(sendEmailWithRetry(baseParams)).rejects.toThrow();
  });

  it("throws immediately on a non-rate-limit error", async () => {
    sendMock.mockResolvedValue({ data: null, error: { name: "validation_error", message: "bad from address" } });
    await expect(sendEmailWithRetry(baseParams)).rejects.toThrow("bad from address");
    expect(sendMock).toHaveBeenCalledTimes(1);
  });
});
