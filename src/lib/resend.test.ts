import { describe, it, expect, vi, beforeEach } from "vitest";

const sendMock = vi.fn();
vi.mock("resend", () => {
  class Resend {
    constructor() {}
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
