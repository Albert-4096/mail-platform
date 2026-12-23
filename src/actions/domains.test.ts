import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } }) } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

import { auth } from "@/lib/auth";
import { createDomain, getDomains } from "./domains";
import { db } from "@/db/client";
import { seedUsers } from "@/test/seed-users";
import { domains } from "@/db/schema";

describe("domain actions", () => {
  beforeEach(async () => {
    await seedUsers("admin");
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } } as never);
    await db.delete(domains);
  });

  it("creates a domain", async () => {
    const result = await createDomain({ hostname: "alberyt.xyz", displayName: "Alberyt" });
    expect(result).toMatchObject({ hostname: "alberyt.xyz", displayName: "Alberyt" });
  });

  it("lowercases the hostname", async () => {
    const result = await createDomain({ hostname: "Alberyt.XYZ", displayName: "Alberyt" });
    expect(result.hostname).toBe("alberyt.xyz");
  });

  it("rejects an invalid hostname", async () => {
    await expect(createDomain({ hostname: "not a domain", displayName: "X" })).rejects.toThrow();
  });

  it("rejects a duplicate hostname", async () => {
    await createDomain({ hostname: "alberyt.xyz", displayName: "Alberyt" });
    await expect(createDomain({ hostname: "alberyt.xyz", displayName: "Again" })).rejects.toThrow("domain_exists");
  });

  it("rejects a payload with an unknown field", async () => {
    await expect(createDomain({ hostname: "alberyt.xyz", displayName: "X", evil: true })).rejects.toThrow();
  });

  it("lists domains", async () => {
    await createDomain({ hostname: "alberyt.xyz", displayName: "Alberyt" });
    await createDomain({ hostname: "example.com", displayName: "Example" });

    const result = await getDomains();
    expect(result.map((d) => d.hostname)).toEqual(expect.arrayContaining(["alberyt.xyz", "example.com"]));
  });

  it("rejects when there is no session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    await expect(createDomain({ hostname: "alberyt.xyz", displayName: "X" })).rejects.toThrow("unauthorized");
  });

  it("rejects when the session exists but TOTP is not verified", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: false } } as never);
    await expect(createDomain({ hostname: "alberyt.xyz", displayName: "X" })).rejects.toThrow("unauthorized");
  });
});
