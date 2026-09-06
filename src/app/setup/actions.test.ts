import { describe, it, expect, beforeEach } from "vitest";
import { createAdminAccount } from "./actions";
import { db } from "@/db/client";
import { sql } from "drizzle-orm";

describe("createAdminAccount", () => {
  beforeEach(async () => {
    await db.execute(sql`delete from "user"`);
  });

  it("creates the first admin account", async () => {
    await expect(
      createAdminAccount({ email: "admin@example.com", password: "a-very-long-test-password-123" }),
    ).resolves.not.toThrow();
  });

  it("refuses a second admin account", async () => {
    await createAdminAccount({ email: "admin@example.com", password: "a-very-long-test-password-123" });
    await expect(
      createAdminAccount({ email: "second@example.com", password: "another-long-password-456" }),
    ).rejects.toThrow("admin_already_exists");
  });
});
