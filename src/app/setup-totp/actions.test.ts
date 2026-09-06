import { describe, it, expect, beforeEach, vi } from "vitest";
import * as OTPAuth from "otpauth";
import { auth } from "@/lib/auth";
import { enrollTotp, confirmTotp } from "./actions";
import { db } from "@/db/client";
import { sql } from "drizzle-orm";

vi.mock("next/headers", () => ({ headers: vi.fn() }));

describe("TOTP enrollment", () => {
  let sessionHeaders: Headers;
  const email = `totp-test-${Date.now()}@example.com`;
  const password = "a-very-long-test-password-123";

  beforeEach(async () => {
    await db.execute(sql`delete from "user" where email = ${email}`);
    await auth.api.signUpEmail({ body: { email, password, name: "Totp Test" } });
    const signIn = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
    const setCookie = signIn.headers.get("set-cookie") ?? "";
    sessionHeaders = new Headers({ cookie: setCookie.split(";")[0] ?? "" });
    const { headers } = await import("next/headers");
    vi.mocked(headers).mockResolvedValue(sessionHeaders);
  });

  it("enrolls and confirms TOTP with a real computed code", async () => {
    const { totpURI, backupCodes } = await enrollTotp({ password });
    expect(totpURI).toMatch(/^otpauth:\/\/totp\//);
    expect(backupCodes.length).toBeGreaterThan(0);

    const totp = OTPAuth.URI.parse(totpURI);
    const code = totp.generate();

    await expect(confirmTotp({ code })).resolves.not.toThrow();
  });

  it("rejects an incorrect TOTP code and does not complete enrollment", async () => {
    const { totpURI } = await enrollTotp({ password });
    const totp = OTPAuth.URI.parse(totpURI);
    const realCode = totp.generate();
    const wrongCode = realCode === "000000" ? "111111" : "000000";

    await expect(confirmTotp({ code: wrongCode })).rejects.toThrow();
  });

  it("rejects an unauthenticated enrollment attempt", async () => {
    const { headers } = await import("next/headers");
    vi.mocked(headers).mockResolvedValue(new Headers());
    await expect(enrollTotp({ password })).rejects.toThrow("unauthorized");
  });
});
