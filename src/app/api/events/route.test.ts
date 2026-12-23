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
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } }) } } }));
    const { GET } = await import("./route");
    const { publishEvent } = await import("@/lib/events");

    const controller = new AbortController();
    const res = await GET(new Request("https://localhost/api/events", { signal: controller.signal }));
    expect(res.status).toBe(200);

    const reader = res.body!.getReader();
    publishEvent({ type: "new-message", userId: "admin", threadId: "t1", messageId: "m1" });
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain('"type":"new-message"');
    controller.abort();
  });

  it("does not leak a mailEvents listener if the client aborts while the session lookup is still pending", async () => {
    vi.resetModules();
    let resolveSession!: (session: { user: { id: string } }) => void;
    const pendingSession = new Promise<{ user: { id: string } }>((resolve) => {
      resolveSession = resolve;
    });
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockReturnValue(pendingSession) } } }));
    const { GET } = await import("./route");
    const { mailEvents } = await import("@/lib/events");

    const baseline = mailEvents.listenerCount("event");
    const controller = new AbortController();
    const resPromise = GET(new Request("https://localhost/api/events", { signal: controller.signal }));

    // Simulate the client disconnecting before the (still in-flight) session lookup resolves.
    controller.abort();
    resolveSession({ user: { id: "admin" } });

    await resPromise;
    expect(mailEvents.listenerCount("event")).toBe(baseline);
  });
});

describe("GET /api/events for another user", () => {
  it("does not stream someone else's mail", async () => {
    vi.resetModules();
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "ale", twoFactorEnabled: true } }) } } }));
    const { GET } = await import("./route");
    const { publishEvent } = await import("@/lib/events");
    const controller = new AbortController();
    const res = await GET(new Request("https://localhost/api/events", { signal: controller.signal }));
    const reader = res.body!.getReader();
    publishEvent({ type: "new-message", userId: "albert", threadId: "secret", messageId: "m1" });
    publishEvent({ type: "new-message", userId: "ale", threadId: "mine", messageId: "m2" });
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain("mine");
    expect(text).not.toContain("secret");
    controller.abort();
  });
});
