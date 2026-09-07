"use server";
import { z } from "zod";
import { db } from "@/db/client";
import { auth } from "@/lib/auth";
import { sql } from "drizzle-orm";

const SetupInput = z.object({
  email: z.string().email(),
  password: z.string().min(12),
}).strict();

export type CreateAdminAccountResult = { success: true } | { success: false; error: "invalid_input" | "admin_already_exists" };

export async function createAdminAccount(input: unknown): Promise<CreateAdminAccountResult> {
  // Server Actions turn any thrown error into an HTTP 500 with only an opaque
  // digest, before returning to the caller. A generic error response (not a
  // 500) is required here specifically because this action runs pre-auth and
  // is the only gate against a mass-assignment attempt (e.g. extra `isAdmin`/
  // `role` fields), so both expected failure modes are reported via the
  // return value instead of throwing.
  const parsed = SetupInput.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "invalid_input" };
  }

  const rows = await db.execute<{ count: number }>(sql`select count(*)::int as count from "user"`);
  const count = rows[0]?.count ?? 0;
  if (count > 0) {
    return { success: false, error: "admin_already_exists" };
  }

  await auth.api.signUpEmail({
    body: { email: parsed.data.email, password: parsed.data.password, name: "Admin" },
  });
  return { success: true };
}
