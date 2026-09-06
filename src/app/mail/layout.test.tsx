import { describe, it, expect, vi, beforeEach } from "vitest";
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
});
