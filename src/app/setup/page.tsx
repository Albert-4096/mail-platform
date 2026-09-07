"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createAdminAccount } from "./actions";

export default function SetupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const result = await createAdminAccount({ email, password });
      if (result.success) {
        router.push("/login");
      } else {
        setError("Setup already completed, or the details you entered were invalid.");
      }
    } catch {
      setError("Setup already completed, or the details you entered were invalid.");
    }
  }

  return (
    <form onSubmit={handleSubmit} aria-label="Admin setup">
      <input aria-label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input aria-label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={12} />
      {error && <p role="alert">{error}</p>}
      <button type="submit">Create admin account</button>
    </form>
  );
}
