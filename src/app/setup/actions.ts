"use server";
import { z } from "zod";
import { db } from "@/db/client";
import { auth } from "@/lib/auth";
import { sql } from "drizzle-orm";

const SetupInput = z.object({
  email: z.string().email(),
  password: z.string().min(12),
}).strict();

export async function createAdminAccount(input: unknown): Promise<void> {
  const parsed = SetupInput.parse(input);

  const rows = await db.execute<{ count: number }>(sql`select count(*)::int as count from "user"`);
  const count = rows[0]?.count ?? 0;
  if (count > 0) {
    throw new Error("admin_already_exists");
  }

  await auth.api.signUpEmail({
    body: { email: parsed.email, password: parsed.password, name: "Admin" },
  });
}
