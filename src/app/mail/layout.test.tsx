import { describe, it, expect, vi } from "vitest";
import { redirect } from "next/navigation";
import MailLayout from "./layout";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue({}),
}));
vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue(null) } },
}));

describe("MailLayout", () => {
  it("redirects to /login when there is no session", async () => {
    await MailLayout({ children: <div /> });
    expect(redirect).toHaveBeenCalledWith("/login");
  });

  it("redirects to /setup-totp when session exists but TOTP is not enabled", async () => {
    vi.resetModules();
    vi.doMock("@/lib/auth", () => ({
      auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: false } } as never) } },
    }));
    const { default: MailLayoutFresh } = await import("./layout");
    await MailLayoutFresh({ children: <div /> });
    expect(redirect).toHaveBeenCalledWith("/setup-totp");
  });

  it("renders children without redirecting when TOTP is enabled", async () => {
    vi.mocked(redirect).mockClear();
    vi.resetModules();
    vi.doMock("@/lib/auth", () => ({
      auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } } as never) } },
    }));
    const { default: MailLayoutFresh } = await import("./layout");
    const children = <div>inbox</div>;
    const result = await MailLayoutFresh({ children });
    expect(redirect).not.toHaveBeenCalled();
    expect(result?.props.children).toBe(children);
  });
});
