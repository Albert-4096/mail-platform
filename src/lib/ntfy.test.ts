import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { sendNtfyNotification } from "./ntfy";

describe("sendNtfyNotification", () => {
  const fetchMock = vi.fn();
  const originalEnv = { ...process.env };

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("posts the message to the configured topic URL with title/tags/click headers", async () => {
    process.env.NTFY_URL = "https://ntfy.alberyt.xyz";
    process.env.NTFY_TOPIC = "mail-platform";
    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    await sendNtfyNotification({
      title: "New email",
      message: "From: friend@example.com\nSubject: Hi",
      tags: ["envelope"],
      click: "https://mail.alberyt.xyz",
    });

    expect(fetchMock).toHaveBeenCalledWith("https://ntfy.alberyt.xyz/mail-platform", {
      method: "POST",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        Title: "New email",
        Tags: "envelope",
        Click: "https://mail.alberyt.xyz",
      },
      body: "From: friend@example.com\nSubject: Hi",
    });
  });

  it("strips a trailing slash from NTFY_URL before joining the topic", async () => {
    process.env.NTFY_URL = "https://ntfy.alberyt.xyz/";
    process.env.NTFY_TOPIC = "mail-platform";
    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    await sendNtfyNotification({ message: "hi" });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://ntfy.alberyt.xyz/mail-platform",
      expect.anything(),
    );
  });

  it("does nothing when NTFY_URL or NTFY_TOPIC is unset", async () => {
    delete process.env.NTFY_URL;
    delete process.env.NTFY_TOPIC;

    await sendNtfyNotification({ message: "hi" });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws when ntfy responds with a non-ok status", async () => {
    process.env.NTFY_URL = "https://ntfy.alberyt.xyz";
    process.env.NTFY_TOPIC = "mail-platform";
    fetchMock.mockResolvedValue({ ok: false, status: 503 });

    await expect(sendNtfyNotification({ message: "hi" })).rejects.toThrow(/503/);
  });
});
