"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, Mail } from "lucide-react";
import { AuthCard } from "@/components/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { acceptInvite } from "./actions";

export function InviteForm({ token, name, email }: { token: string; name: string; email: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const accepted = await acceptInvite({ token, password });
      if (!accepted) {
        setError("This link no longer works. Ask Albert for a new one.");
        return;
      }
      const { error: signInError } = await authClient.signIn.email({ email: accepted.email, password });
      router.push(signInError ? "/login" : "/setup-totp");
    } catch {
      setError("Could not save your password. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard icon={Mail} title={`Hi, ${name}`} description="Choose a password for your mailbox. Next, you connect an authenticator app.">
      <form onSubmit={(e) => void handleSubmit(e)} aria-label="Choose password" className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email" className="text-sm font-medium">You sign in with</Label>
          <Input id="email" type="email" autoComplete="username" value={email} readOnly className="h-10" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password" className="text-sm font-medium">Password</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={12}
            autoFocus
            className="h-10"
          />
          <p className="text-xs text-muted-foreground">At least 12 characters.</p>
        </div>
        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <Button type="submit" disabled={loading} className="h-10 w-full font-medium">
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Continue
        </Button>
      </form>
    </AuthCard>
  );
}
