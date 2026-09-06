import { describe, it, expect, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

describe("GET /api/events", () => {
  it("rejects an unauthenticated request", async () => {
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue(null) } } }));
    const { GET } = await import("./route");
    const res = await GET(new Request("https://localhost/api/events"));
    expect(res.status).toBe(401);
  });

  it("streams a published event to an authenticated connection", async () => {
    vi.resetModules();
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin" } }) } } }));
    const { GET } = await import("./route");
    const { publishEvent } = await import("@/lib/events");

    const controller = new AbortController();
    const res = await GET(new Request("https://localhost/api/events", { signal: controller.signal }));
    expect(res.status).toBe(200);

    const reader = res.body!.getReader();
    publishEvent({ type: "new-message", threadId: "t1", messageId: "m1" });
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain('"type":"new-message"');
    controller.abort();
  });
});
