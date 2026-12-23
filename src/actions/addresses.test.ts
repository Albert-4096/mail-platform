import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn().mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } }) } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));

import { auth } from "@/lib/auth";
import { createAddress } from "./addresses";
import { db } from "@/db/client";
import { seedUsers } from "@/test/seed-users";
import { domains, addresses } from "@/db/schema";
import { eq } from "drizzle-orm";

describe("address actions", () => {
  beforeEach(async () => {
    await seedUsers("admin");
    vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: "admin", twoFactorEnabled: true } } as never);
    await db.delete(domains); // cascades addresses
  });

  async function seedDomain() {
    const [domain] = await db.insert(domains).values({ hostname: "alberyt.xyz", displayName: "Alberyt" }).returning();
    return domain!;
  }

  it("creates an address under a domain", async () => {
    const domain = await seedDomain();
    const result = await createAddress({ domainId: domain.id, localPart: "albert", displayName: "Albert" });
    expect(result).toMatchObject({ domainId: domain.id, localPart: "albert", displayName: "Albert", isDefault: false });
  });

  it("lowercases the local part", async () => {
    const domain = await seedDomain();
    const result = await createAddress({ domainId: domain.id, localPart: "Albert", displayName: "Albert" });
    expect(result.localPart).toBe("albert");
  });

  it("demotes the previous default when a new address is made default", async () => {
    const domain = await seedDomain();
    const first = await createAddress({ domainId: domain.id, localPart: "admin", displayName: "Admin", isDefault: true });
    const second = await createAddress({ domainId: domain.id, localPart: "albert", displayName: "Albert", isDefault: true });

    const firstRow = await db.query.addresses.findFirst({ where: eq(addresses.id, first.id) });
    expect(firstRow?.isDefault).toBe(false);
    expect(second.isDefault).toBe(true);
  });

  it("rejects a duplicate local part on the same domain", async () => {
    const domain = await seedDomain();
    await createAddress({ domainId: domain.id, localPart: "albert", displayName: "Albert" });
    await expect(
      createAddress({ domainId: domain.id, localPart: "albert", displayName: "Again" }),
    ).rejects.toThrow("address_exists");
  });

  it("rejects an invalid local part", async () => {
    const domain = await seedDomain();
    await expect(
      createAddress({ domainId: domain.id, localPart: "not valid!", displayName: "X" }),
    ).rejects.toThrow();
  });

  it("rejects a payload with an unknown field", async () => {
    const domain = await seedDomain();
    await expect(
      createAddress({ domainId: domain.id, localPart: "albert", displayName: "X", evil: true }),
    ).rejects.toThrow();
  });

  it("rejects when there is no session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);
    const domain = await seedDomain();
    await expect(
      createAddress({ domainId: domain.id, localPart: "albert", displayName: "X" }),
    ).rejects.toThrow("unauthorized");
  });
});
