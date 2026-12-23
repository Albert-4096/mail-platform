import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { invites } from "@/db/schema";
import { session, twoFactor, user } from "@/db/auth-schema";

const INVITE_DAYS = 7;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** A one-time link that lets this user (re)set their sign-in. Replaces any earlier link. */
export async function createInviteLink(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const values = { tokenHash: hash(token), userId, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) };
  await db.insert(invites).values(values).onConflictDoUpdate({ target: invites.userId, set: values });
  return `${process.env.NEXT_PUBLIC_APP_URL}/invite/${token}`;
}

export async function getInvitedUser(token: string): Promise<{ id: string; name: string; email: string } | null> {
  const [row] = await db.select({ id: user.id, name: user.name, email: user.email })
    .from(invites)
    .innerJoin(user, eq(user.id, invites.userId))
    .where(and(eq(invites.tokenHash, hash(token)), gt(invites.expiresAt, new Date())));
  return row ?? null;
}

/** Spends the link: sets the password, drops old sessions and restarts two-factor enrollment. */
export async function spendInvite(token: string, password: string): Promise<{ email: string } | null> {
  const invited = await getInvitedUser(token);
  if (!invited) return null;
  const ctx = await auth.$context;
  const passwordHash = await ctx.password.hash(password);

  const [spent] = await db.delete(invites).where(eq(invites.tokenHash, hash(token))).returning();
  if (!spent) return null;

  await db.delete(session).where(eq(session.userId, invited.id));
  await db.delete(twoFactor).where(eq(twoFactor.userId, invited.id));
  await db.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, invited.id));
  const accounts = await ctx.internalAdapter.findAccounts(invited.id);
  if (accounts.some((a) => a.providerId === "credential")) {
    await ctx.internalAdapter.updatePassword(invited.id, passwordHash);
  } else {
    await ctx.internalAdapter.linkAccount({
      userId: invited.id, providerId: "credential", accountId: invited.id, password: passwordHash,
    });
  }
  return { email: invited.email };
}
