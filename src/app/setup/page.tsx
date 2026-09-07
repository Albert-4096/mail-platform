"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createAdminAccount } from "./actions";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ShieldAlert, AlertCircle, Loader2 } from "lucide-react";

export default function SetupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await createAdminAccount({ email, password });
      if (result.success) {
        router.push("/login");
      } else {
        setError("Setup already completed, or the details you entered were invalid.");
      }
    } catch {
      setError("Setup already completed, or the details you entered were invalid.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center p-4 bg-muted/20">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Initial Setup</h1>
          <p className="text-sm text-muted-foreground">
            Create the primary administrator account for this instance
          </p>
        </div>

        <form onSubmit={handleSubmit} aria-label="Admin setup" className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email" className="text-sm font-medium">Administrator Email</Label>
            <Input
              id="email"
              aria-label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
              placeholder="admin@example.com"
              className="h-10"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="password" className="text-sm font-medium">Master Password</Label>
            <Input
              id="password"
              aria-label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={12}
              placeholder="Minimum 12 characters"
              className="h-10"
            />
            <p className="text-xs text-muted-foreground">Must be at least 12 characters long.</p>
          </div>

          {error && (
            <div role="alert" className="flex items-center gap-2 p-3 text-sm rounded-lg bg-destructive/10 text-destructive border border-destructive/20">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" disabled={loading} className="w-full h-10 font-medium">
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Create admin account
          </Button>
        </form>
      </div>
    </div>
  );
}
