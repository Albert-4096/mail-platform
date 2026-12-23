"use server";
import { z } from "zod";
import { spendInvite } from "@/lib/invites";

const AcceptInput = z.object({ token: z.string().min(1), password: z.string().min(12) }).strict();

export async function acceptInvite(input: unknown): Promise<{ email: string } | null> {
  const parsed = AcceptInput.safeParse(input);
  return parsed.success ? spendInvite(parsed.data.token, parsed.data.password) : null;
}
