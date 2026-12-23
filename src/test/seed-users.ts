import { db } from "@/db/client";
import { user } from "@/db/auth-schema";

// Test-only: leaves exactly these users, oldest (the admin) first.
export async function seedUsers(...ids: string[]) {
  await db.delete(user);
  await db.insert(user).values(ids.map((id, i) => ({
    id, name: id, email: `${id}@login.test`, twoFactorEnabled: true, createdAt: new Date(2026, 0, 1 + i),
  })));
}
