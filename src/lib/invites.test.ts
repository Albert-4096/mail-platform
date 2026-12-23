import { describe, it, expect, vi, beforeEach } from "vitest";

const currentUser = vi.hoisted(() => ({ id: "albert" }));
vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));
vi.mock("@/lib/require-session", () => ({ requireAdminSession: async () => ({ user: currentUser }) }));

import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { invites } from "@/db/schema";
import { session, user } from "@/db/auth-schema";
import { seedUsers } from "@/test/seed-users";
import { createSignInLink, invitePerson } from "@/actions/people";
import { getInvitedUser, spendInvite } from "./invites";

const PASSWORD = "a-very-long-test-password-123";
const tokenOf = (link: string) => link.split("/invite/")[1]!;
const signIn = (password: string) => auth.api.signInEmail({ body: { email: "ale@example.com", password } });

describe("invites", () => {
  beforeEach(() => seedUsers("albert"));

  it("creates an account that can sign in only after the link is used, once", async () => {
    const token = tokenOf((await invitePerson({ name: "Ale", email: "Ale@example.com" })).link);
    await expect(signIn(PASSWORD)).rejects.toThrow();

    expect(await getInvitedUser(token)).toMatchObject({ name: "Ale", email: "ale@example.com" });
    expect(await spendInvite(token, PASSWORD)).toEqual({ email: "ale@example.com" });
    await expect(signIn(PASSWORD)).resolves.toBeTruthy();
    expect(await spendInvite(token, "another-long-password-456")).toBeNull();
  });

  it("rejects an expired link and a link that a newer one replaced", async () => {
    const first = tokenOf((await invitePerson({ name: "Ale", email: "ale@example.com" })).link);
    const ale = await db.query.user.findFirst({ where: eq(user.email, "ale@example.com") });
    const second = tokenOf((await createSignInLink({ userId: ale!.id })).link);
    expect(await getInvitedUser(first)).toBeNull();
    await db.update(invites).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await spendInvite(second, PASSWORD)).toBeNull();
  });

  it("works as recovery: new password, old sessions gone, authenticator set up again", async () => {
    await spendInvite(tokenOf((await invitePerson({ name: "Ale", email: "ale@example.com" })).link), PASSWORD);
    await signIn(PASSWORD);
    const ale = await db.query.user.findFirst({ where: eq(user.email, "ale@example.com") });
    await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, ale!.id));

    await spendInvite(tokenOf((await createSignInLink({ userId: ale!.id })).link), "another-long-password-456");
    expect(await db.query.session.findMany({ where: eq(session.userId, ale!.id) })).toHaveLength(0);
    expect((await db.query.user.findFirst({ where: eq(user.id, ale!.id) }))!.twoFactorEnabled).toBe(false);
    await expect(signIn(PASSWORD)).rejects.toThrow();
    await expect(signIn("another-long-password-456")).resolves.toBeTruthy();
  });
});
