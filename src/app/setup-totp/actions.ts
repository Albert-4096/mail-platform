"use server";
import { z } from "zod";
import QRCode from "qrcode";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";

const EnrollInput = z.object({ password: z.string().min(1) }).strict();
const ConfirmInput = z.object({ code: z.string().length(6) }).strict();

export async function enrollTotp(input: unknown): Promise<{ totpURI: string; qrCode: string; backupCodes: string[] }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = EnrollInput.parse(input);

  const result = await auth.api.enableTwoFactor({
    body: { password: parsed.password, method: "totp" },
    headers: await headers(),
  });
  if (result.method !== "totp") throw new Error("unexpected_enable_response");
  return { totpURI: result.totpURI, qrCode: await QRCode.toDataURL(result.totpURI, { margin: 1, width: 360 }), backupCodes: result.backupCodes };
}

export async function confirmTotp(input: unknown): Promise<void> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) throw new Error("unauthorized");
  const parsed = ConfirmInput.parse(input);

  await auth.api.verifyTOTP({
    body: { code: parsed.code },
    headers: await headers(),
  });
}
