import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

describe("GET /api/attachments/[id]", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("rejects an unauthenticated request", async () => {
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue(null) } } }));
    const { GET } = await import("./route");
    const res = await GET(new Request("https://localhost/api/attachments/abc"), { params: Promise.resolve({ id: "abc" }) });
    expect(res.status).toBe(401);
  });

  it("returns 404 for an unknown attachment id when authenticated", async () => {
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } }) } } }));
    const { GET } = await import("./route");
    const res = await GET(
      new Request("https://localhost/api/attachments/00000000-0000-0000-0000-000000000000"),
      { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) },
    );
    expect(res.status).toBe(404);
  });

  it("returns 400 for a non-uuid id when authenticated", async () => {
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } }) } } }));
    const { GET } = await import("./route");
    const res = await GET(new Request("https://localhost/api/attachments/not-a-uuid"), { params: Promise.resolve({ id: "not-a-uuid" }) });
    expect(res.status).toBe(400);
  });

  it("rejects a request whose session exists but has not verified TOTP", async () => {
    vi.doMock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: false } }) } } }));
    const { GET } = await import("./route");
    const res = await GET(
      new Request("https://localhost/api/attachments/00000000-0000-0000-0000-000000000000"),
      { params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }) },
    );
    expect(res.status).toBe(401);
  });
});
