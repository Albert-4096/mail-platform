"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { enrollTotp, confirmTotp } from "./actions";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KeyRound, ShieldCheck, AlertCircle, Loader2, Key } from "lucide-react";

export default function SetupTotpPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [totpURI, setTotpURI] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleEnroll(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await enrollTotp({ password });
      setTotpURI(result.totpURI);
      setBackupCodes(result.backupCodes);
    } catch {
      setError("Could not start two-factor setup. Check your password and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await confirmTotp({ code });
      router.push("/mail");
    } catch {
      setError("Invalid code. Try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!totpURI) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 bg-muted/20">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-xl space-y-6">
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <KeyRound className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Two-Factor Enrollment</h1>
            <p className="text-sm text-muted-foreground">
              Two-factor authentication is required for this account. Re-enter your password to begin enrollment.
            </p>
          </div>

          <form onSubmit={handleEnroll} aria-label="Set up two-factor authentication" className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password" className="text-sm font-medium">Account Password</Label>
              <Input
                id="password"
                aria-label="Password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoFocus
                placeholder="••••••••••••"
                className="h-10"
              />
            </div>

            {error && (
              <div role="alert" className="flex items-center gap-2 p-3 text-sm rounded-lg bg-destructive/10 text-destructive border border-destructive/20">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" disabled={loading} className="w-full h-10 font-medium">
              {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Continue
            </Button>
          </form>
        </div>
      </div>
    );
  }

  const secret = new URL(totpURI).searchParams.get("secret");

  return (
    <div className="flex flex-1 items-center justify-center p-4 bg-muted/20">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-8 shadow-xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Configure Authenticator</h1>
          <p className="text-sm text-muted-foreground">
            Add this key to your authenticator app (1Password, Bitwarden, Google Authenticator, etc.)
          </p>
        </div>

        <div className="space-y-3 rounded-lg border border-border bg-muted/50 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            <Key className="h-3.5 w-3.5" />
            <span>Manual Entry Key</span>
          </div>
          <p className="text-sm font-mono font-bold tracking-wider text-foreground break-all bg-background p-2.5 rounded border border-border select-all">
            {secret}
          </p>
        </div>

        {backupCodes.length > 0 && (
          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Emergency Backup Codes
            </p>
            <p className="text-xs text-muted-foreground">
              Save these backup codes somewhere safe. Each code works once if you lose access to your device:
            </p>
            <ul className="grid grid-cols-2 gap-1.5 pt-1 font-mono text-xs">
              {backupCodes.map((c) => (
                <li key={c} className="bg-background px-2 py-1 rounded border border-border select-all text-center">
                  {c}
                </li>
              ))}
            </ul>
          </div>
        )}

        <form onSubmit={handleConfirm} aria-label="Confirm two-factor code" className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="confirm-code" className="text-sm font-medium">Verify 6-Digit Code</Label>
            <Input
              id="confirm-code"
              aria-label="6-digit code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              minLength={6}
              maxLength={6}
              autoFocus
              placeholder="123456"
              className="text-center tracking-widest text-lg font-mono h-11"
            />
          </div>

          {error && (
            <div role="alert" className="flex items-center gap-2 p-3 text-sm rounded-lg bg-destructive/10 text-destructive border border-destructive/20">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" disabled={loading} className="w-full h-10 font-medium">
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Confirm
          </Button>
        </form>
      </div>
    </div>
  );
}
