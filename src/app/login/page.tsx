"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const { data, error: signInError } = await authClient.signIn.email({ email, password });
    if (signInError) {
      setError("Invalid email or password.");
      return;
    }
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setNeedsTotp(true);
      return;
    }
    router.push("/mail");
  }

  async function handleTotpSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const { error: verifyError } = await authClient.twoFactor.verifyTotp({ code: totpCode });
    if (verifyError) {
      setError("Invalid code.");
      return;
    }
    router.push("/mail");
  }

  if (needsTotp) {
    return (
      <form onSubmit={handleTotpSubmit} aria-label="Enter two-factor code">
        <input aria-label="6-digit code" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} required minLength={6} maxLength={6} />
        {error && <p role="alert">{error}</p>}
        <button type="submit">Verify</button>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} aria-label="Log in">
      <input aria-label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input aria-label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      {error && <p role="alert">{error}</p>}
      <button type="submit">Log in</button>
    </form>
  );
}
