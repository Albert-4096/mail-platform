"use server";
import { asc } from "drizzle-orm";
import { z } from "zod";
import { requireAdminSession, requireVerifiedSession } from "@/lib/require-session";
import { auth } from "@/lib/auth";
import { createInviteLink } from "@/lib/invites";
import { getAdminUserId, getAllAddresses } from "@/lib/mail/owners";
import { db } from "@/db/client";
import { user } from "@/db/auth-schema";

export async function getMe(): Promise<{ id: string; isAdmin: boolean }> {
  const session = await requireVerifiedSession();
  return { id: session.user.id, isAdmin: session.user.id === (await getAdminUserId()) };
}

export interface PersonSummary {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  addresses: string[];
}

export async function getPeople(): Promise<PersonSummary[]> {
  await requireAdminSession();
  const [rows, all] = await Promise.all([db.query.user.findMany({ orderBy: [asc(user.createdAt)] }), getAllAddresses()]);
  return rows.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    isActive: Boolean(u.twoFactorEnabled),
    addresses: all.filter((a) => a.ownerId === u.id).map((a) => a.email),
  }));
}

const InvitePersonInput = z.object({ name: z.string().min(1).max(100), email: z.string().email() }).strict();

// The account exists from this moment, so addresses can be assigned and mail
// collected before the person opens the link. It has no password until they do.
export async function invitePerson(input: unknown): Promise<{ link: string }> {
  await requireAdminSession();
  const parsed = InvitePersonInput.parse(input);
  const email = parsed.email.toLowerCase();

  const ctx = await auth.$context;
  if (await ctx.internalAdapter.findUserByEmail(email)) throw new Error("person_exists");
  const created = await ctx.internalAdapter.createUser({ name: parsed.name, email, emailVerified: true }, { method: "email-password" });
  return { link: await createInviteLink(created.id) };
}

const NewLinkInput = z.object({ userId: z.string().min(1) }).strict();

export async function createSignInLink(input: unknown): Promise<{ link: string }> {
  await requireAdminSession();
  return { link: await createInviteLink(NewLinkInput.parse(input).userId) };
}
