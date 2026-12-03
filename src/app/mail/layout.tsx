import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import type { ReactNode } from "react";

export default async function MailLayout({ children }: { children: ReactNode }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login");
    return;
  }
  if (!session.user.twoFactorEnabled) {
    redirect("/setup-totp");
    return;
  }
  return <div className="flex h-dvh overflow-hidden bg-[radial-gradient(circle_at_76%_-10%,rgb(47_119_99/0.16),transparent_35%)]">{children}</div>;
}
