import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface AuthCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
  maxWidthClassName?: string;
}

export function AuthCard({ icon: Icon, title, description, children, maxWidthClassName = "max-w-md" }: AuthCardProps) {
  return (
    <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-muted/20 p-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_-10%,color-mix(in_oklch,var(--primary)_10%,transparent),transparent_70%)]"
      />
      <div className={`relative w-full ${maxWidthClassName} space-y-6 rounded-2xl border border-border bg-card p-8 shadow-xl`}>
        <div className="flex flex-col items-center space-y-2 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Icon className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        {children}
      </div>
    </div>
  );
}
