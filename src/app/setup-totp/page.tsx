"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { enrollTotp, confirmTotp } from "./actions";

export default function SetupTotpPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [totpURI, setTotpURI] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleEnroll(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const result = await enrollTotp({ password });
      setTotpURI(result.totpURI);
      setBackupCodes(result.backupCodes);
    } catch {
      setError("Could not start two-factor setup. Check your password and try again.");
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await confirmTotp({ code });
      router.push("/mail");
    } catch {
      setError("Invalid code. Try again.");
    }
  }

  if (!totpURI) {
    return (
      <form onSubmit={handleEnroll} aria-label="Set up two-factor authentication">
        <p>Two-factor authentication is required for this account. Enter your password to begin.</p>
        <input aria-label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p role="alert">{error}</p>}
        <button type="submit">Continue</button>
      </form>
    );
  }

  return (
    <div>
      <p>Add this to your authenticator app, then enter the 6-digit code it shows.</p>
      <p>Manual entry key: <code>{new URL(totpURI).searchParams.get("secret")}</code></p>
      <p>Save these backup codes somewhere safe — each works once if you lose your authenticator:</p>
      <ul>{backupCodes.map((c) => <li key={c}>{c}</li>)}</ul>
      <form onSubmit={handleConfirm} aria-label="Confirm two-factor code">
        <input aria-label="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} required minLength={6} maxLength={6} />
        {error && <p role="alert">{error}</p>}
        <button type="submit">Confirm</button>
      </form>
    </div>
  );
}
