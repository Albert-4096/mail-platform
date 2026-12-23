import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/db/client";

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg" }),
  emailAndPassword: { enabled: true },
  // Accounts are only created server-side (first-run setup). The HTTP endpoint would
  // let anyone register, enroll TOTP and read the mailbox.
  disabledPaths: ["/sign-up/email"],
  // nextCookies must be last so it can apply any Set-Cookie response from
  // auth.api.* calls made directly inside Next.js server actions (e.g. the
  // TOTP enrollment/confirm actions), which otherwise never reach the browser.
  plugins: [twoFactor(), nextCookies()],
  advanced: {
    useSecureCookies: true,
  },
});
