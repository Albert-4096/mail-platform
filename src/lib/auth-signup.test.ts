import { describe, it, expect } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { auth } from "./auth";

describe("public sign-up", () => {
  it("cannot create an account over HTTP", async () => {
    await db.execute(sql`delete from "user"`);
    const res = await auth.handler(new Request(`${process.env.BETTER_AUTH_URL}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: process.env.BETTER_AUTH_URL! },
      body: JSON.stringify({ email: "attacker@example.com", password: "a-very-long-test-password-123", name: "x" }),
    }));
    expect(res.status).toBe(404);
    const rows = await db.execute(sql`select id from "user"`);
    expect(rows).toHaveLength(0);
  });
});
