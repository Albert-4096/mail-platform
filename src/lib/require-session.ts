import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getAdminUserId } from "@/lib/mail/owners";

/**
 * Fail-closed session check used by every Server Action and Route Handler that
 * touches mail data. Requires both a live session AND a fully-verified (TOTP
 * enrolled) user — matching the check src/app/mail/layout.tsx already performs
 * for page navigation, so a session in the pre-TOTP-enrollment window can't
 * reach mail data via a direct action/route call either.
 */
export async function requireVerifiedSession() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session || !session.user.twoFactorEnabled) {
    throw new Error("unauthorized");
  }
  return session;
}

/** For the shared configuration: domains, addresses and accounts. */
export async function requireAdminSession() {
  const session = await requireVerifiedSession();
  if (session.user.id !== (await getAdminUserId())) throw new Error("forbidden");
  return session;
}
